import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function detectLanIpv4ForMobileBuild() {
  const interfaces = os.networkInterfaces()
  const candidates = []
  const virtualRe = /(vethernet|virtual|vbox|vmware|hyper-v|wsl|docker|br-|veth|tun|tap|tailscale|zerotier|hamachi|loopback)/i
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue
      if (!addr.address || addr.address.startsWith('169.254.')) continue
      let score = /wi-?fi|wlan|wireless/i.test(name) ? 100 : /ethernet|eth\d|en\d/i.test(name) ? 70 : virtualRe.test(name) ? -100 : 20
      if (addr.address.startsWith('192.168.')) score += 30
      else if (addr.address.startsWith('10.')) score += 20
      candidates.push({ address: addr.address, score })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.address ?? null
}

function loadFirebaseFallbackFromGoogleServices() {
  if (process.env.NEXT_PUBLIC_FIREBASE_API_KEY && process.env.NEXT_PUBLIC_FIREBASE_APP_ID) {
    return {}
  }
  try {
    const gsPath = path.resolve(process.cwd(), 'android/app/google-services.json')
    if (!fs.existsSync(gsPath)) return {}
    const parsed = JSON.parse(fs.readFileSync(gsPath, 'utf8'))
    const projectId = parsed?.project_info?.project_id || ''
    const projectNumber = parsed?.project_info?.project_number || ''
    const storageBucket = parsed?.project_info?.storage_bucket || (projectId ? `${projectId}.firebasestorage.app` : '')
    const client = Array.isArray(parsed?.client) ? parsed.client[0] : null
    const apiKey = client?.api_key?.[0]?.current_key || ''
    const appId = client?.client_info?.mobilesdk_app_id || ''
    if (!projectId || !apiKey || !appId) return {}
    return {
      NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || apiKey,
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || projectId,
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:
        process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || storageBucket,
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
        process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || projectNumber,
      NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || appId,
    }
  } catch {
    return {}
  }
}

/** @type {import('next').NextConfig} */
const backendUrl = process.env.BACKEND_URL || 'http://127.0.0.1:4000'
const isCapacitorExport = process.env.CAPACITOR_BUILD === '1'
const firebaseFallbackEnv = loadFirebaseFallbackFromGoogleServices()
const detectedLanIp = isCapacitorExport ? detectLanIpv4ForMobileBuild() : null
const mobileBuildEnv = isCapacitorExport
  ? {
      NEXT_PUBLIC_LAN_API_BASE_URL:
        process.env.NEXT_PUBLIC_LAN_API_BASE_URL || (detectedLanIp ? `http://${detectedLanIp}:4000` : ''),
    }
  : {}
const mergedPublicEnv = { ...firebaseFallbackEnv, ...mobileBuildEnv }

const nextConfig = {
  devIndicators: false,
  ...(Object.keys(mergedPublicEnv).length > 0 ? { env: mergedPublicEnv } : {}),
  ...(isCapacitorExport
    ? {
        output: 'export',
        trailingSlash: true,
      }
    : {}),
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  ...(!isCapacitorExport
    ? {
        async rewrites() {
          return [
            {
              source: '/api/:path*',
              destination: `${backendUrl}/api/:path*`,
            },
          ]
        },
      }
    : {}),
}

export default nextConfig
