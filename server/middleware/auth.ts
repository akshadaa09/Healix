import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../config/env'
import { User } from '../models/User'
import { isFirebaseAdminConfigured, verifyFirebaseIdToken } from '../services/firebaseAdmin'

export interface AuthUser {
  id: string
  email: string
  phoneNumber?: string
  name: string
  role: 'user' | 'doctor' | 'admin'
  status?: 'active' | 'review' | 'suspended'
  doctorSlug?: string
  regId?: string
  authProviders?: string[]
  firebaseLinked?: boolean
  emailVerified?: boolean
  phoneVerified?: boolean
  hasPassword?: boolean
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

export function signAuthToken(user: { id: string; email?: string; role: 'user' | 'doctor' | 'admin' }, remember = true): string {
  return jwt.sign(
    { sub: user.id, email: user.email || '', role: user.role },
    env.JWT_SECRET,
    { expiresIn: remember ? env.JWT_EXPIRES_IN : '12h' } as jwt.SignOptions,
  )
}

export function setAuthCookie(res: Response, token: string, remember = true): void {
  res.cookie('healix_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.IS_PROD,
    path: '/',
    ...(remember ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
  })
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie('healix_token', { path: '/' })
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const cookieToken = req.cookies?.healix_token as string | undefined
    const token = bearer || cookieToken

    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please log in.' })
      return
    }

    let user: {
      _id: { toString(): string }
      email?: string
      phoneNumber?: string
      name: string
      role: 'user' | 'doctor' | 'admin'
      status?: 'active' | 'review' | 'suspended'
      doctorSlug?: string
      regId?: string
      authProviders?: string[]
      firebaseUid?: string
      emailVerified?: boolean
      phoneVerified?: boolean
      passwordHash?: string
    } | null = null

    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as { sub?: string }
      if (decoded.sub) {
        user = await User.findById(decoded.sub)
          .select('_id email phoneNumber name role status doctorSlug regId authProviders firebaseUid emailVerified phoneVerified +passwordHash')
          .lean()
      }
    } catch {
      // Fallback: if caller sent a Firebase ID token directly and Firebase Admin is configured, verify it
      if (bearer && isFirebaseAdminConfigured()) {
        const fb = await verifyFirebaseIdToken(bearer)
        user = await User.findOne({ firebaseUid: fb.uid })
          .select('_id email phoneNumber name role status doctorSlug regId authProviders firebaseUid emailVerified phoneVerified +passwordHash')
          .lean()
      }
    }

    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid. Please log in again.' })
      return
    }

    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' })
      return
    }

    req.user = {
      id: user._id.toString(),
      email: user.email || '',
      phoneNumber: user.phoneNumber || '',
      name: user.name,
      role: user.role,
      status: user.status || 'active',
      doctorSlug: user.doctorSlug,
      regId: user.regId,
      authProviders: user.authProviders || ['password'],
      firebaseLinked: Boolean(user.firebaseUid),
      emailVerified: Boolean(user.emailVerified),
      phoneVerified: Boolean(user.phoneVerified),
      hasPassword: Boolean(user.passwordHash),
    }
    next()
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please log in again.' })
  }
}

export function requireRole(...roles: Array<'user' | 'doctor' | 'admin'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient permissions.' })
      return
    }
    next()
  }
}
