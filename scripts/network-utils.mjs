import os from 'node:os'
import net from 'node:net'
import { execFileSync } from 'node:child_process'

const VIRTUAL_INTERFACE_RE =
  /(vethernet|virtual|vbox|vmware|hyper-v|wsl|docker|br-|veth|tun|tap|tailscale|zerotier|hamachi|loopback)/i

function scoreInterfaceName(name) {
  if (/wi-?fi|wlan|wireless/i.test(name)) return 100
  if (/ethernet|eth\d|en\d/i.test(name)) return 70
  if (VIRTUAL_INTERFACE_RE.test(name)) return -100
  return 20
}

function isPrivateLanIpv4(ip) {
  if (!ip || ip === '127.0.0.1' || ip.startsWith('169.254.')) return false
  if (ip.startsWith('192.168.') || ip.startsWith('10.')) return true
  const parts = ip.split('.').map(Number)
  return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31
}

export function detectLanIpv4() {
  const interfaces = os.networkInterfaces()
  const candidates = []

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue
      if (!addr.address || addr.address.startsWith('169.254.')) continue
      let score = scoreInterfaceName(name)
      if (isPrivateLanIpv4(addr.address)) {
        score += addr.address.startsWith('192.168.') ? 30 : 20
      }
      candidates.push({ name, address: addr.address, score })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.address ?? null
}

export function isPortListening(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const done = (result) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
    socket.connect(port, host)
  })
}

export async function freePort(port, logger = console) {
  const listening = await isPortListening(port, '127.0.0.1', 500)
  if (!listening) return false

  const selfPid = process.pid
  try {
    if (process.platform === 'win32') {
      const psCmd = `Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique`
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      const pids = out
        .split(/\r?\n/)
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((pid) => Number.isInteger(pid) && pid > 4 && pid !== selfPid)

      for (const pid of pids) {
        logger.log(`[HEALIX] Stopping stale process PID ${pid} on port ${port}...`)
        try {
          execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
            stdio: 'ignore',
          })
        } catch {
          // ignore if already exited
        }
      }
    } else {
      try {
        const out = execFileSync('lsof', ['-ti', `:${Number(port)}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        })
        const pids = out
          .split(/\r?\n/)
          .map((s) => Number.parseInt(s.trim(), 10))
          .filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== selfPid)
        for (const pid of pids) {
          logger.log(`[HEALIX] Stopping stale process PID ${pid} on port ${port}...`)
          try {
            process.kill(pid, 'SIGKILL')
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore if lsof unavailable
      }
    }
  } catch {
    // best-effort cleanup
  }

  for (let i = 0; i < 10; i += 1) {
    if (!(await isPortListening(port, '127.0.0.1', 300))) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return !(await isPortListening(port, '127.0.0.1', 300))
}

export async function checkHttpHealth(url, { expectJsonOk = false, timeoutMs = 4000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) {
      return { ok: false, status: res.status, reason: `HTTP ${res.status}` }
    }
    if (expectJsonOk) {
      const data = await res.json().catch(() => null)
      if (!data || data.ok !== true) {
        return { ok: false, status: res.status, reason: 'JSON ok !== true' }
      }
    }
    return { ok: true, status: res.status }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      reason: err?.name === 'AbortError' ? 'timeout' : err?.message || 'network error',
    }
  } finally {
    clearTimeout(timer)
  }
}
