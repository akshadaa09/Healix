import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

const envPath = path.resolve(process.cwd(), '.env')
dotenv.config({ path: envPath })
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') })

const trim = (v?: string) => (v ?? '').trim()
const isProd = trim(process.env.NODE_ENV) === 'production'

const mongoUri = trim(process.env.MONGODB_URI)
if (!mongoUri) {
  throw new Error('MONGODB_URI is required in environment variables. Refusing to fall back to localhost.')
}

const jwtSecret = trim(process.env.JWT_SECRET)
if (isProd && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production.')
}

function collectMapServerKeys(): string[] {
  const keys: string[] = []
  const push = (k?: string) => {
    const t = trim(k)
    if (t && !keys.includes(t)) keys.push(t)
  }
  push(process.env.GOOGLE_PLACES_API_KEY)
  push(process.env.GOOGLE_ROUTES_API_KEY)
  push(process.env.GOOGLE_MAPS_SERVER_API_KEY)
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    for (const line of lines) {
      if (line.startsWith('GOOGLE_MAPS_SERVER_API_KEY=')) {
        push(line.slice('GOOGLE_MAPS_SERVER_API_KEY='.length))
      }
    }
  }
  push(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY)
  return keys
}

const mapServerKeys = collectMapServerKeys()

export const env = {
  PORT: Number(trim(process.env.API_PORT) || (trim(process.env.RENDER) ? '4000' : trim(process.env.PORT)) || 4000),
  NODE_ENV: trim(process.env.NODE_ENV) || 'development',
  IS_PROD: isProd,
  MONGODB_URI: mongoUri,
  MONGODB_DB_NAME: trim(process.env.MONGODB_DB_NAME) || 'healix',
  FRONTEND_URL: trim(process.env.FRONTEND_URL) || trim(process.env.RENDER_EXTERNAL_URL) || 'http://localhost:3000',
  JWT_SECRET: jwtSecret || 'healix-dev-only-jwt-secret-change-in-production',
  JWT_EXPIRES_IN: trim(process.env.JWT_EXPIRES_IN) || '7d',
  GEMINI_API_KEY: trim(process.env.GEMINI_API_KEY),
  GEMINI_MODEL: trim(process.env.GEMINI_MODEL) || 'gemini-2.5-flash',
  GOOGLE_MAPS_SERVER_API_KEY: mapServerKeys[0] || '',
  GOOGLE_MAPS_SERVER_KEYS: mapServerKeys,
  GOOGLE_PLACES_API_KEY: trim(process.env.GOOGLE_PLACES_API_KEY),
  GOOGLE_ROUTES_API_KEY: trim(process.env.GOOGLE_ROUTES_API_KEY),
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: trim(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY),
  WHATSAPP_ACCESS_TOKEN: trim(process.env.WHATSAPP_ACCESS_TOKEN),
  WHATSAPP_PHONE_NUMBER_ID: trim(process.env.WHATSAPP_PHONE_NUMBER_ID),
  WHATSAPP_BUSINESS_ACCOUNT_ID: trim(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID),
  WHATSAPP_VERIFY_TOKEN: trim(process.env.WHATSAPP_VERIFY_TOKEN),
  WHATSAPP_APP_SECRET: trim(process.env.WHATSAPP_APP_SECRET),
  YOUTUBE_API_KEY: trim(process.env.YOUTUBE_API) || trim(process.env.YOUTUBE_API_KEY),
  VAPID_PUBLIC_KEY: trim(process.env.VAPID_PUBLIC_KEY),
  VAPID_PRIVATE_KEY: trim(process.env.VAPID_PRIVATE_KEY),
  VAPID_SUBJECT: trim(process.env.VAPID_SUBJECT) || 'mailto:support@healix.health',
  SMTP_HOST: trim(process.env.SMTP_HOST),
  SMTP_PORT: Number(trim(process.env.SMTP_PORT) || 587),
  SMTP_USER: trim(process.env.SMTP_USER),
  SMTP_PASS: trim(process.env.SMTP_PASS),
  SMTP_FROM: trim(process.env.SMTP_FROM) || 'Healix <no-reply@healix.health>',
  FIREBASE_PROJECT_ID: trim(process.env.FIREBASE_PROJECT_ID),
  FIREBASE_CLIENT_EMAIL: trim(process.env.FIREBASE_CLIENT_EMAIL),
  FIREBASE_PRIVATE_KEY: trim(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n'),
  FIREBASE_SERVICE_ACCOUNT_JSON: trim(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
  FIREBASE_SERVICE_ACCOUNT_PATH:
    trim(process.env.FIREBASE_SERVICE_ACCOUNT_PATH) || path.resolve(process.cwd(), 'secrets', 'firebase-service-account.json'),
  UPLOAD_DIR: path.resolve(process.cwd(), 'uploads'),
}
