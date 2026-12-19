import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { detectLanIpv4 } from './network-utils.mjs'

const require = createRequire(import.meta.url)
const nextBin = require.resolve('next/dist/bin/next')
const isMobile = process.argv.includes('--mobile') || process.env.CAPACITOR_BUILD === '1'
const lanIp = isMobile ? detectLanIpv4() : null
const lanApiUrl = lanIp ? `http://${lanIp}:4000` : ''

if (isMobile) {
  console.log(
    `[HEALIX] Building mobile bundle with LAN API target: ${lanApiUrl || 'none detected (will fall back to emulator 10.0.2.2:4000)'}`,
  )
}

const res = spawnSync(process.execPath, [nextBin, 'build', '--webpack'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    ...(isMobile
      ? {
          CAPACITOR_BUILD: '1',
          NEXT_PUBLIC_LAN_API_BASE_URL:
            process.env.NEXT_PUBLIC_LAN_API_BASE_URL || lanApiUrl,
        }
      : {}),
  },
})

process.exit(res.status ?? 1)
