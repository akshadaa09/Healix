import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { checkHttpHealth, detectLanIpv4, freePort } from './network-utils.mjs'

const require = createRequire(import.meta.url)

const args = process.argv.slice(2)
const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1]
const mode = modeArg === 'start' ? 'start' : 'dev'

const API_PORT = 4000
const WEB_PORT = 3000
const API_HEALTH_URL = `http://127.0.0.1:${API_PORT}/api/health`
const WEB_ROOT_URL = `http://127.0.0.1:${WEB_PORT}/`
const WEB_PROXY_HEALTH_URL = `http://127.0.0.1:${WEB_PORT}/api/health`

const API_HEALTH_INTERVAL_MS = 10_000
const WEB_HEALTH_INTERVAL_MS = 15_000
const MAX_RESTARTS_WINDOW = 8
const RESTART_WINDOW_MS = 120_000

function resolveCliScript(pkgSpecifier, fallbackRel) {
  try {
    return require.resolve(pkgSpecifier)
  } catch {
    const abs = path.resolve(process.cwd(), fallbackRel)
    if (fs.existsSync(abs)) return abs
    throw new Error(`Unable to locate CLI script for ${pkgSpecifier}`)
  }
}

const nextBin = resolveCliScript('next/dist/bin/next', 'node_modules/next/dist/bin/next')
const tsxBin = resolveCliScript('tsx/cli', 'node_modules/tsx/dist/cli.mjs')

const lanIp = detectLanIpv4()
const lanApiUrl = lanIp ? `http://${lanIp}:${API_PORT}` : null

let shuttingDown = false

function killChildTree(child) {
  if (!child || child.killed || child.exitCode !== null) return
  try {
    if (process.platform === 'win32' && child.pid) {
      execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
    } else {
      child.kill('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null) {
          try {
            child.kill('SIGKILL')
          } catch {
            // ignore
          }
        }
      }, 3000).unref()
    }
  } catch {
    try {
      child.kill()
    } catch {
      // ignore
    }
  }
}

function prefixStream(stream, label, writer) {
  let buffer = ''
  stream.on('data', (chunk) => {
    buffer += chunk.toString()
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (line.length > 0) writer(`[${label}] ${line}\n`)
    }
  })
  stream.on('end', () => {
    if (buffer.length > 0) writer(`[${label}] ${buffer}\n`)
  })
}

class SupervisedService {
  constructor({ name, port, healthUrl, expectJsonOk, buildSpawnSpec }) {
    this.name = name
    this.port = port
    this.healthUrl = healthUrl
    this.expectJsonOk = expectJsonOk
    this.buildSpawnSpec = buildSpawnSpec
    this.child = null
    this.restarting = false
    this.consecutiveHealthFailures = 0
    this.restartTimestamps = []
    this.lastStartedAt = 0
    this.onBeforeStart = null
  }

  async start() {
    if (shuttingDown) return
    await freePort(this.port, console)
    if (typeof this.onBeforeStart === 'function') {
      await this.onBeforeStart()
    }
    if (shuttingDown) return

    const { command, args: cmdArgs, env } = this.buildSpawnSpec()
    const child = spawn(command, cmdArgs, {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    this.child = child
    this.lastStartedAt = Date.now()
    this.consecutiveHealthFailures = 0

    if (child.stdout) prefixStream(child.stdout, this.name, (s) => process.stdout.write(s))
    if (child.stderr) prefixStream(child.stderr, this.name, (s) => process.stderr.write(s))

    child.on('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      if (shuttingDown || this.restarting) return
      console.error(
        `[${this.name}] Exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'}). Recovering...`,
      )
      void this.scheduleRestart('unexpected exit')
    })

    child.on('error', (err) => {
      if (this.child !== child) return
      console.error(`[${this.name}] Process spawn error: ${err.message}`)
    })
  }

  async waitUntilHealthy(timeoutMs = 45_000) {
    const deadline = Date.now() + timeoutMs
    while (!shuttingDown && Date.now() < deadline) {
      if (!this.child && !this.restarting) return false
      const res = await checkHttpHealth(this.healthUrl, {
        expectJsonOk: this.expectJsonOk,
        timeoutMs: 2500,
      })
      if (res.ok) return true
      await new Promise((r) => setTimeout(r, 500))
    }
    return false
  }

  async probeHealth() {
    if (shuttingDown || this.restarting || !this.child) return
    // Allow brief grace right after start
    if (Date.now() - this.lastStartedAt < 8000) return

    const res = await checkHttpHealth(this.healthUrl, {
      expectJsonOk: this.expectJsonOk,
      timeoutMs: 4000,
    })
    if (res.ok) {
      this.consecutiveHealthFailures = 0
      return
    }
    this.consecutiveHealthFailures += 1
    console.warn(
      `[${this.name}] Health check failed (${this.consecutiveHealthFailures}/2): ${res.reason}`,
    )
    if (this.consecutiveHealthFailures >= 2) {
      console.error(`[${this.name}] Unhealthy on port ${this.port}. Restarting cleanly...`)
      await this.scheduleRestart(`failed health check: ${res.reason}`)
    }
  }

  async scheduleRestart(reason) {
    if (shuttingDown || this.restarting) return
    this.restarting = true

    try {
      const now = Date.now()
      this.restartTimestamps = this.restartTimestamps.filter((ts) => now - ts < RESTART_WINDOW_MS)
      if (this.restartTimestamps.length >= MAX_RESTARTS_WINDOW) {
        console.error(
          `[${this.name}] Reached ${MAX_RESTARTS_WINDOW} restarts within 2 minutes; cooling down for 15s (${reason}).`,
        )
        await new Promise((r) => setTimeout(r, 15_000))
        this.restartTimestamps = []
      }

      const attempt = this.restartTimestamps.length
      this.restartTimestamps.push(Date.now())
      const backoffMs = attempt === 0 ? 1000 : attempt === 1 ? 2000 : 5000

      if (this.child) {
        killChildTree(this.child)
        this.child = null
      }

      await new Promise((r) => setTimeout(r, backoffMs))
      if (!shuttingDown) {
        await this.start()
        const healthy = await this.waitUntilHealthy(35_000)
        if (healthy) {
          console.log(`[${this.name}] Recovered cleanly on port ${this.port}.`)
        }
      }
    } finally {
      this.restarting = false
    }
  }

  stop() {
    if (this.child) {
      killChildTree(this.child)
      this.child = null
    }
  }
}

const apiService = new SupervisedService({
  name: 'API',
  port: API_PORT,
  healthUrl: API_HEALTH_URL,
  expectJsonOk: true,
  buildSpawnSpec: () => ({
    command: process.execPath,
    args: mode === 'dev' ? [tsxBin, 'watch', 'server/index.ts'] : [tsxBin, 'server/index.ts'],
    env: {
      PORT: String(API_PORT),
      API_PORT: String(API_PORT),
      BACKEND_URL: `http://127.0.0.1:${API_PORT}`,
      FRONTEND_URL: process.env.FRONTEND_URL || `http://localhost:${WEB_PORT}`,
      NODE_ENV: mode === 'start' ? 'production' : process.env.NODE_ENV || 'development',
    },
  }),
})

const webService = new SupervisedService({
  name: 'WEB',
  port: WEB_PORT,
  healthUrl: WEB_ROOT_URL,
  expectJsonOk: false,
  buildSpawnSpec: () => ({
    command: process.execPath,
    args: [nextBin, mode === 'dev' ? 'dev' : 'start', '-H', '0.0.0.0', '-p', String(WEB_PORT)],
    env: {
      PORT: String(WEB_PORT),
      API_PORT: String(API_PORT),
      BACKEND_URL: `http://127.0.0.1:${API_PORT}`,
      NEXT_PUBLIC_LAN_API_BASE_URL: lanApiUrl || '',
      NODE_ENV: mode === 'start' ? 'production' : 'development',
    },
  }),
})

function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`\n[HEALIX] Received ${signal}. Stopping Web & API servers...`)
  webService.stop()
  apiService.stop()
  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

async function main() {
  console.log(`[HEALIX] Starting supervised ${mode.toUpperCase()} environment...`)
  console.log(`[HEALIX] Fixed API port     : http://127.0.0.1:${API_PORT}`)
  console.log(`[HEALIX] Web localhost URL  : http://localhost:${WEB_PORT}`)
  if (lanApiUrl) {
    console.log(`[HEALIX] Android Wi-Fi API  : ${lanApiUrl}`)
  } else {
    console.log(`[HEALIX] Android Wi-Fi API  : (no private LAN IP detected; emulator 10.0.2.2:${API_PORT} ready)`)
  }

  await apiService.start()
  console.log('[HEALIX] Waiting for Express API /api/health readiness...')
  const apiReady = await apiService.waitUntilHealthy(45_000)
  if (!apiReady) {
    console.error('[HEALIX] Express API failed initial health check within 45s.')
    shutdown('STARTUP_FAILURE')
    return
  }
  console.log(`[HEALIX] API healthy at ${API_HEALTH_URL}`)

  await webService.start()
  const webReady = await webService.waitUntilHealthy(60_000)
  if (webReady) {
    const proxyOk = await checkHttpHealth(WEB_PROXY_HEALTH_URL, { expectJsonOk: true, timeoutMs: 4000 })
    console.log(
      `[HEALIX] Web healthy at http://localhost:${WEB_PORT} (proxy /api/health -> ${proxyOk.ok ? 'OK' : proxyOk.reason})`,
    )
  } else {
    console.warn('[HEALIX] Next.js took longer than 60s; supervisor will keep monitoring it.')
  }

  setInterval(() => {
    void apiService.probeHealth()
  }, API_HEALTH_INTERVAL_MS).unref()

  setInterval(() => {
    void webService.probeHealth()
  }, WEB_HEALTH_INTERVAL_MS).unref()
}

void main()
