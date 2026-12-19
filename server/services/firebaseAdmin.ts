import fs from 'fs'
import path from 'path'
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app'
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth'
import { env } from '../config/env'
import { HttpError } from '../middleware/errorHandler'

let cachedApp: App | null = null
let cachedProjectId: string | undefined

function parseServiceAccountRaw(raw: string): ServiceAccount | null {
  const parsed = JSON.parse(raw) as {
    type?: string
    project_id?: string
    client_email?: string
    private_key?: string
  }
  if (parsed.type && parsed.type !== 'service_account') return null
  if (parsed.project_id && parsed.client_email && parsed.private_key) {
    return {
      projectId: parsed.project_id.trim(),
      clientEmail: parsed.client_email.trim(),
      privateKey: parsed.private_key.replace(/\\n/g, '\n'),
    }
  }
  return null
}

function loadServiceAccount(): ServiceAccount | null {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const sa = parseServiceAccountRaw(env.FIREBASE_SERVICE_ACCOUNT_JSON)
      if (sa) return sa
    } catch {
      // fall through to other credential sources
    }
  }

  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKey: env.FIREBASE_PRIVATE_KEY,
    }
  }

  if (env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    try {
      const resolvedPath = path.isAbsolute(env.FIREBASE_SERVICE_ACCOUNT_PATH)
        ? env.FIREBASE_SERVICE_ACCOUNT_PATH
        : path.resolve(process.cwd(), env.FIREBASE_SERVICE_ACCOUNT_PATH)
      if (fs.existsSync(resolvedPath)) {
        const raw = fs.readFileSync(resolvedPath, 'utf8')
        const sa = parseServiceAccountRaw(raw)
        if (sa) return sa
      }
    } catch {
      // return null cleanly on unreadable or invalid file
    }
  }

  return null
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(loadServiceAccount())
}

export function initializeFirebaseAdmin(): { configured: boolean; projectId?: string; error?: string } {
  try {
    const app = getFirebaseAdminApp()
    return {
      configured: true,
      projectId: cachedProjectId || (app.options.credential ? loadServiceAccount()?.projectId : undefined),
    }
  } catch (err) {
    return {
      configured: false,
      error: err instanceof Error ? err.message : 'Firebase Admin initialization failed.',
    }
  }
}

function getFirebaseAdminApp(): App {
  if (cachedApp) return cachedApp
  const sa = loadServiceAccount()
  const existing = getApps()[0]
  if (existing) {
    cachedApp = existing
    cachedProjectId = sa?.projectId
    return existing
  }
  if (!sa) {
    throw new HttpError(
      503,
      'Firebase Authentication is not configured on the server. Place secrets/firebase-service-account.json or set FIREBASE_* environment variables.',
      'FIREBASE_NOT_CONFIGURED',
    )
  }
  cachedProjectId = sa.projectId
  cachedApp = initializeApp({ credential: cert(sa), projectId: sa.projectId })
  return cachedApp
}

export interface VerifiedFirebaseUser {
  uid: string
  email?: string
  emailVerified: boolean
  phoneNumber?: string
  name?: string
  signInProvider: string
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const app = getFirebaseAdminApp()
  let decoded: DecodedIdToken
  try {
    decoded = await getAuth(app).verifyIdToken(idToken, true)
  } catch (err) {
    const code = (err as { code?: string })?.code || ''
    if (code === 'auth/id-token-revoked' || code === 'auth/id-token-expired') {
      throw new HttpError(401, 'Your Firebase session expired. Please sign in again.', 'FIREBASE_TOKEN_EXPIRED')
    }
    if (code === 'auth/user-disabled') {
      throw new HttpError(403, 'This Firebase account has been disabled.', 'FIREBASE_USER_DISABLED')
    }
    throw new HttpError(401, 'Invalid Firebase authentication token.', 'FIREBASE_TOKEN_INVALID')
  }

  const signInProvider = decoded.firebase?.sign_in_provider || 'firebase'
  return {
    uid: decoded.uid,
    email: decoded.email ? decoded.email.trim().toLowerCase() : undefined,
    emailVerified: Boolean(decoded.email_verified),
    phoneNumber: decoded.phone_number ? decoded.phone_number.trim() : undefined,
    name: typeof decoded.name === 'string' ? decoded.name.trim() : undefined,
    signInProvider,
  }
}
