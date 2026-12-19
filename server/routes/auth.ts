import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { Router, type Request } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { clearAuthCookie, requireAuth, setAuthCookie, signAuthToken } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { authRateLimiter } from '../middleware/rateLimit'
import { verifyFirebaseIdToken } from '../services/firebaseAdmin'
import { Appointment } from '../models/Doctor'
import { Conversation, type IChatMessage } from '../models/Conversation'
import { HealthReading } from '../models/HealthReading'
import { Medicine, PrescriptionDocument } from '../models/Medicine'
import { SavedScheme } from '../models/Scheme'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { EmailVerificationOtp, User } from '../models/User'
import { UserProfile } from '../models/UserProfile'
import { ActivityRecord, DietPlan, LifestyleRoutinePlan, MealLog, SleepRecord, WaterIntake } from '../models/WellnessLogs'
import { BreathingSession, WellnessFavorite, WellnessFlowPlan } from '../models/WellnessLibrary'
import { PushSubscriptionModel, ReminderRule } from '../models/PushNotification'
import { WhatsAppMessageLog } from '../models/WhatsAppLog'
import { Notification, WellnessProgress } from '../models/WellnessProgress'
import fs from 'fs'
import path from 'path'
import {
  validateDobAndAge,
  validateEmail,
  validatePassword,
  validatePersonName,
  validatePhoneNumber,
} from '../../lib/validation'
import { syncMedicineReminders } from '../services/reminders'
import { ensureProgress, getUserSnapshot } from '../services/wellness'

const router = Router()

function hashEmailOtp(email: string, code: string): string {
  return crypto.createHash('sha256').update(`${email.toLowerCase()}:${code}:${env.JWT_SECRET}`).digest('hex')
}

function getOptionalAuthUserId(req: Request): string | null {
  try {
    const authHeader = req.headers.authorization
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const cookieToken = req.cookies?.healix_token as string | undefined
    const token = bearer || cookieToken
    if (!token) return null
    const decoded = jwt.verify(token, env.JWT_SECRET) as { sub?: string }
    return decoded.sub || null
  } catch {
    return null
  }
}

function serializeAuthUser(user: {
  _id: { toString(): string }
  name: string
  email?: string
  phoneNumber?: string
  role: 'user' | 'doctor' | 'admin'
  authProviders?: string[]
  firebaseUid?: string
  emailVerified?: boolean
  phoneVerified?: boolean
  passwordHash?: string
}) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email || '',
    phoneNumber: user.phoneNumber || '',
    role: user.role,
    authProviders: user.authProviders || ['password'],
    firebaseLinked: Boolean(user.firebaseUid),
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    hasPassword: Boolean(user.passwordHash),
  }
}

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name.').max(120),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  phoneNumber: z.string().trim().min(8, 'Mobile phone number is required.').max(25),
  dob: z.string().trim().min(8, 'Date of birth is required.').max(20),
  age: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  gender: z.enum(['', 'Prefer not to say', 'Female', 'Male', 'Non-binary', 'Other']).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  emailVerificationToken: z.string().trim().optional(),
  firebasePhoneIdToken: z.string().trim().optional(),
})

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Please enter your password.'),
  remember: z.boolean().optional().default(true),
})

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
})

const resetSchema = z.object({
  token: z.string().min(10, 'Invalid reset token.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
})

router.post('/email/send-code', authRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
      })
      .parse(req.body)

    const emailCheck = validateEmail(body.email, { required: true })
    if (!emailCheck.ok) throw new HttpError(400, emailCheck.error || 'Enter a valid email address.')
    const cleanEmail = emailCheck.normalized!

    const authUserId = getOptionalAuthUserId(req)
    if (authUserId) {
      const conflict = await User.findOne({ email: cleanEmail, _id: { $ne: authUserId } }).lean()
      if (conflict) throw new HttpError(409, 'This email address is already registered to another account.')
      const me = await User.findById(authUserId).lean()
      if (me && me.email === cleanEmail && me.emailVerified) {
        res.json({
          ok: true,
          alreadyVerified: true,
          email: cleanEmail,
          message: 'Your email address is already verified.',
        })
        return
      }
    } else {
      const existing = await User.findOne({ email: cleanEmail }).lean()
      if (existing) {
        throw new HttpError(409, 'An account with this email already exists.')
      }
    }

    const code = String(crypto.randomInt(100000, 1000000))
    const codeHash = hashEmailOtp(cleanEmail, code)
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000)

    await EmailVerificationOtp.deleteMany({ email: cleanEmail })
    await EmailVerificationOtp.create({
      email: cleanEmail,
      ...(authUserId ? { userId: authUserId } : {}),
      codeHash,
      attempts: 0,
      expiresAt,
    })

    const isLocalHostRuntime = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.)/i.test(env.FRONTEND_URL)
    const devCode = !env.SMTP_HOST && (!env.IS_PROD || isLocalHostRuntime) ? code : undefined
    res.json({
      ok: true,
      email: cleanEmail,
      expiresInSec: 900,
      message: devCode
        ? 'A 6-digit verification code has been generated.'
        : 'A 6-digit verification code has been sent to your email.',
      ...(devCode ? { devCode } : {}),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/email/verify-code', authRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
        code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
      })
      .parse(req.body)

    const emailCheck = validateEmail(body.email, { required: true })
    if (!emailCheck.ok) throw new HttpError(400, emailCheck.error || 'Enter a valid email address.')
    const cleanEmail = emailCheck.normalized!

    const record = await EmailVerificationOtp.findOne({
      email: cleanEmail,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 })

    if (!record) {
      throw new HttpError(400, 'Verification code has expired or was not found. Request a new code.')
    }
    if (record.attempts >= 5) {
      await EmailVerificationOtp.deleteMany({ email: cleanEmail })
      throw new HttpError(429, 'Too many incorrect code attempts. Request a new verification code.')
    }

    const candidateHash = hashEmailOtp(cleanEmail, body.code)
    const a = Buffer.from(candidateHash, 'hex')
    const b = Buffer.from(record.codeHash, 'hex')
    const matched = a.length === b.length && crypto.timingSafeEqual(a, b)
    if (!matched) {
      record.attempts += 1
      await record.save()
      throw new HttpError(400, 'Incorrect 6-digit verification code. Please check and try again.')
    }

    await EmailVerificationOtp.deleteMany({ email: cleanEmail })

    const authUserId = getOptionalAuthUserId(req)
    if (authUserId) {
      const conflict = await User.findOne({ email: cleanEmail, _id: { $ne: authUserId } }).lean()
      if (conflict) throw new HttpError(409, 'This email address is already registered to another account.')
      await Promise.all([
        User.updateOne({ _id: authUserId }, { $set: { email: cleanEmail, emailVerified: true } }),
        UserProfile.updateOne({ userId: authUserId }, { $set: { email: cleanEmail } }),
      ])
    }

    const emailVerificationToken = jwt.sign(
      { purpose: 'email-verify', email: cleanEmail },
      env.JWT_SECRET,
      { expiresIn: '20m' },
    )

    res.json({
      ok: true,
      verified: true,
      email: cleanEmail,
      emailVerificationToken,
    })
  } catch (err) {
    next(err)
  }
})

router.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body)
    const nameCheck = validatePersonName(body.name, { label: 'Full name', required: true })
    if (!nameCheck.ok) throw new HttpError(400, nameCheck.error || 'Enter a valid full name.')
    const emailCheck = validateEmail(body.email, { required: true })
    if (!emailCheck.ok) throw new HttpError(400, emailCheck.error || 'Enter a valid email address.')
    const phoneCheck = validatePhoneNumber(body.phoneNumber, { required: true, label: 'Mobile number' })
    if (!phoneCheck.ok) throw new HttpError(400, phoneCheck.error || 'Enter a valid mobile number.')
    const dobAgeCheck = validateDobAndAge(body.dob, body.age)
    if (!dobAgeCheck.ok) {
      throw new HttpError(400, dobAgeCheck.dobError || dobAgeCheck.ageError || 'Enter a valid Date of Birth and Age.')
    }
    if (!body.dob.trim()) throw new HttpError(400, 'Date of Birth is required.')
    if (!body.age.trim()) throw new HttpError(400, 'Age is required.')
    const passCheck = validatePassword(body.password)
    if (!passCheck.ok) throw new HttpError(400, passCheck.error || 'Enter a stronger password.')

    const cleanEmail = emailCheck.normalized!
    const cleanName = nameCheck.normalized!
    const cleanPhone = phoneCheck.normalized!

    const [existsEmail, existsPhone] = await Promise.all([
      User.findOne({ email: cleanEmail }).lean(),
      User.findOne({ phoneNumber: cleanPhone }).lean(),
    ])
    if (existsEmail) {
      throw new HttpError(409, 'An account with this email already exists.')
    }
    if (existsPhone) {
      throw new HttpError(409, 'An account with this mobile number already exists.')
    }

    let emailVerified = false
    if (body.emailVerificationToken) {
      try {
        const decoded = jwt.verify(body.emailVerificationToken, env.JWT_SECRET) as {
          purpose?: string
          email?: string
        }
        if (decoded.purpose !== 'email-verify' || decoded.email !== cleanEmail) {
          throw new HttpError(400, 'Email verification token does not match the entered email address.')
        }
        emailVerified = true
      } catch (err) {
        if (err instanceof HttpError) throw err
        throw new HttpError(400, 'Email verification expired. Please verify your email code again.')
      }
    }

    let phoneVerified = false
    let firebaseUid: string | undefined
    const authProviders = ['password']
    if (body.firebasePhoneIdToken) {
      const fb = await verifyFirebaseIdToken(body.firebasePhoneIdToken)
      if (!fb.phoneNumber) {
        throw new HttpError(400, 'Firebase token did not contain a verified mobile number.')
      }
      const fbNorm = validatePhoneNumber(fb.phoneNumber, { required: true })
      const fbPhone = fbNorm.normalized || fb.phoneNumber
      if (fbPhone !== cleanPhone && fb.phoneNumber.slice(-10) !== cleanPhone.slice(-10)) {
        throw new HttpError(400, 'Verified mobile OTP number does not match the phone number entered.')
      }
      const uidConflict = await User.findOne({ firebaseUid: fb.uid }).lean()
      if (uidConflict) {
        throw new HttpError(409, 'This verified mobile number is already linked to another account.')
      }
      firebaseUid = fb.uid
      phoneVerified = true
      if (!authProviders.includes('phone')) authProviders.push('phone')
    }

    const passwordHash = await bcrypt.hash(body.password, 10)
    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      passwordHash,
      emailVerified,
      phoneVerified,
      ...(firebaseUid ? { firebaseUid } : {}),
      authProviders,
      lastLoginAt: new Date(),
    })

    await Promise.all([
      UserProfile.create({
        userId: user._id,
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        dob: body.dob.trim(),
        age: body.age.trim(),
        ...(body.gender ? { gender: body.gender } : {}),
        onboarded: false,
      }),
      ensureProgress(user._id.toString()),
    ])

    const token = signAuthToken({ id: user._id.toString(), email: user.email, role: user.role }, true)
    setAuthCookie(res, token, true)

    res.status(201).json({
      token,
      user: serializeAuthUser(user),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body)
    const user = await User.findOne({ email: body.email }).select('+passwordHash')
    if (!user) {
      throw new HttpError(401, 'Email or password is incorrect.')
    }
    if (!user.passwordHash) {
      throw new HttpError(400, 'This account uses Google or Mobile OTP sign-in. Please continue with Google or Mobile Number.')
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash)
    if (!valid) {
      throw new HttpError(401, 'Email or password is incorrect.')
    }

    user.lastLoginAt = new Date()
    await user.save()

    const token = signAuthToken(
      { id: user._id.toString(), email: user.email, role: user.role },
      body.remember,
    )
    setAuthCookie(res, token, body.remember)

    res.json({
      token,
      user: serializeAuthUser(user),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/firebase', authRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        idToken: z.string().min(20, 'Valid Firebase ID token is required.'),
        remember: z.boolean().optional().default(true),
        displayName: z.string().trim().min(2).max(120).optional(),
      })
      .parse(req.body)

    const fb = await verifyFirebaseIdToken(body.idToken)
    let user = await User.findOne({ firebaseUid: fb.uid }).select('+passwordHash')
    let linkedExisting = false

    if (!user && fb.email && fb.emailVerified) {
      const emailOwner = await User.findOne({ email: fb.email }).select('+passwordHash')
      if (emailOwner) {
        if (emailOwner.firebaseUid && emailOwner.firebaseUid !== fb.uid) {
          throw new HttpError(409, 'This email is already associated with another verified sign-in account.')
        }
        if (!emailOwner.emailVerified) {
          throw new HttpError(
            409,
            'An account with this unverified email already exists. Sign in with your password first and link Google from Profile.',
          )
        }
        user = emailOwner
        linkedExisting = true
      }
    }

    if (!user && fb.phoneNumber) {
      const phoneOwner = await User.findOne({ phoneNumber: fb.phoneNumber }).select('+passwordHash')
      if (phoneOwner) {
        if (phoneOwner.firebaseUid && phoneOwner.firebaseUid !== fb.uid) {
          throw new HttpError(409, 'This mobile number is already linked to another verified account.')
        }
        if (!phoneOwner.phoneVerified) {
          throw new HttpError(
            409,
            'An unverified account with this phone number exists. Sign in with your existing method first to link this number.',
          )
        }
        user = phoneOwner
        linkedExisting = true
      }
    }

    const fallbackName =
      body.displayName ||
      fb.name ||
      (fb.email ? fb.email.split('@')[0] : fb.phoneNumber ? `Member ${fb.phoneNumber.slice(-4)}` : 'Healix Member')

    if (!user) {
      user = await User.create({
        name: fallbackName.slice(0, 120),
        ...(fb.email ? { email: fb.email } : {}),
        ...(fb.phoneNumber ? { phoneNumber: fb.phoneNumber } : {}),
        firebaseUid: fb.uid,
        authProviders: [fb.signInProvider],
        emailVerified: fb.emailVerified,
        phoneVerified: Boolean(fb.phoneNumber),
        lastLoginAt: new Date(),
      })

      await Promise.all([
        UserProfile.create({
          userId: user._id,
          fullName: user.name,
          ...(fb.email ? { email: fb.email } : {}),
          ...(fb.phoneNumber ? { phone: fb.phoneNumber } : {}),
          onboarded: false,
        }),
        ensureProgress(user._id.toString()),
      ])
    } else {
      if (!user.firebaseUid) user.firebaseUid = fb.uid
      if (fb.email && fb.emailVerified && !user.email) {
        const dupEmail = await User.findOne({ email: fb.email, _id: { $ne: user._id } }).lean()
        if (!dupEmail) {
          user.email = fb.email
          user.emailVerified = true
        }
      } else if (fb.email && fb.emailVerified && user.email === fb.email) {
        user.emailVerified = true
      }
      if (fb.phoneNumber && !user.phoneNumber) {
        const dupPhone = await User.findOne({ phoneNumber: fb.phoneNumber, _id: { $ne: user._id } }).lean()
        if (!dupPhone) {
          user.phoneNumber = fb.phoneNumber
          user.phoneVerified = true
        }
      } else if (fb.phoneNumber && user.phoneNumber === fb.phoneNumber) {
        user.phoneVerified = true
      }
      if (!user.authProviders.includes(fb.signInProvider)) {
        user.authProviders.push(fb.signInProvider)
      }
      user.lastLoginAt = new Date()
      await user.save()

      await UserProfile.updateOne(
        { userId: user._id },
        {
          $setOnInsert: { fullName: user.name, onboarded: false },
          ...(fb.email ? { $set: { email: fb.email } } : {}),
          ...(fb.phoneNumber ? { $set: { phone: fb.phoneNumber } } : {}),
        },
        { upsert: true },
      )
    }

    const token = signAuthToken({ id: user._id.toString(), email: user.email, role: user.role }, body.remember)
    setAuthCookie(res, token, body.remember)

    res.json({
      token,
      linked: linkedExisting,
      user: serializeAuthUser(user),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/firebase/link', requireAuth, authRateLimiter, async (req, res, next) => {
  try {
    const body = z.object({ idToken: z.string().min(20, 'Valid Firebase ID token is required.') }).parse(req.body)
    const fb = await verifyFirebaseIdToken(body.idToken)
    const currentUser = await User.findById(req.user!.id).select('+passwordHash')
    if (!currentUser) throw new HttpError(404, 'Account not found.')

    const uidConflict = await User.findOne({ firebaseUid: fb.uid, _id: { $ne: currentUser._id } }).lean()
    if (uidConflict) {
      throw new HttpError(409, 'This Google or Mobile credential is already linked to another HEALIX account.')
    }

    if (fb.email && fb.emailVerified) {
      const emailConflict = await User.findOne({ email: fb.email, _id: { $ne: currentUser._id } }).lean()
      if (emailConflict) {
        throw new HttpError(409, 'This verified email belongs to another account.')
      }
      if (!currentUser.email) currentUser.email = fb.email
      if (currentUser.email === fb.email) currentUser.emailVerified = true
    }

    if (fb.phoneNumber) {
      const phoneConflict = await User.findOne({ phoneNumber: fb.phoneNumber, _id: { $ne: currentUser._id } }).lean()
      if (phoneConflict) {
        throw new HttpError(409, 'This mobile number is already registered with another account.')
      }
      currentUser.phoneNumber = fb.phoneNumber
      currentUser.phoneVerified = true
    }

    currentUser.firebaseUid = fb.uid
    if (!currentUser.authProviders.includes(fb.signInProvider)) {
      currentUser.authProviders.push(fb.signInProvider)
    }
    await currentUser.save()

    await UserProfile.updateOne(
      { userId: currentUser._id },
      {
        $set: {
          ...(fb.email ? { email: fb.email } : {}),
          ...(fb.phoneNumber ? { phone: fb.phoneNumber } : {}),
        },
      },
    )

    res.json({
      ok: true,
      user: serializeAuthUser(currentUser),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/logout', (_req, res) => {
  clearAuthCookie(res)
  res.json({ ok: true })
})

router.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = forgotSchema.parse(req.body)
    const user = await User.findOne({ email: body.email })

    let devResetUrl: string | undefined
    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex')
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
      user.resetPasswordTokenHash = tokenHash
      user.resetPasswordExpires = new Date(Date.now() + 30 * 60 * 1000) // 30 minutes
      await user.save()

      const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${rawToken}`
      if (!env.IS_PROD && !env.SMTP_HOST) {
        // Return link in dev mode when no SMTP server is configured so local flows can be verified end-to-end
        devResetUrl = resetUrl
      }
    }

    res.json({
      ok: true,
      message: 'If an account exists for this email, a password reset link has been generated.',
      ...(devResetUrl ? { devResetUrl } : {}),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const body = resetSchema.parse(req.body)
    const passCheck = validatePassword(body.password)
    if (!passCheck.ok) throw new HttpError(400, passCheck.error || 'Enter a valid password.')
    const tokenHash = crypto.createHash('sha256').update(body.token).digest('hex')

    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpires: { $gt: new Date() },
    }).select('+resetPasswordTokenHash +resetPasswordExpires +passwordHash')

    if (!user) {
      throw new HttpError(400, 'This reset link is invalid or has expired.')
    }

    user.passwordHash = await bcrypt.hash(body.password, 10)
    user.resetPasswordTokenHash = undefined
    user.resetPasswordExpires = undefined
    await user.save()

    res.json({ ok: true, message: 'Password updated successfully. You can now log in.' })
  } catch (err) {
    next(err)
  }
})

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        currentPassword: z.string().optional().default(''),
        newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
      })
      .parse(req.body)
    const passCheck = validatePassword(body.newPassword)
    if (!passCheck.ok) throw new HttpError(400, passCheck.error || 'Enter a stronger new password.')

    const user = await User.findById(req.user!.id).select('+passwordHash')
    if (!user) throw new HttpError(404, 'Account not found.')

    if (user.passwordHash) {
      if (!body.currentPassword) throw new HttpError(400, 'Enter your current password.')
      const valid = await bcrypt.compare(body.currentPassword, user.passwordHash)
      if (!valid) throw new HttpError(400, 'Current password is incorrect.')
    }

    user.passwordHash = await bcrypt.hash(body.newPassword, 10)
    if (!user.authProviders.includes('password')) user.authProviders.push('password')
    await user.save()
    res.json({ ok: true, message: 'Password updated successfully.' })
  } catch (err) {
    next(err)
  }
})

router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        password: z.string().optional().default(''),
        confirmText: z.string().optional().default(''),
      })
      .parse(req.body || {})
    const userId = req.user!.id
    const user = await User.findById(userId).select('+passwordHash')
    if (!user) throw new HttpError(404, 'Account not found.')

    if (user.passwordHash) {
      if (!body.password) throw new HttpError(400, 'Confirm your password to delete your account.')
      const valid = await bcrypt.compare(body.password, user.passwordHash)
      if (!valid) throw new HttpError(400, 'Incorrect password.')
    } else if (body.confirmText !== 'DELETE') {
      throw new HttpError(400, 'Type DELETE to confirm deleting your account.')
    }

    const docs = await PrescriptionDocument.find({ userId }).lean()
    for (const doc of docs) {
      const fullPath = path.resolve(env.UPLOAD_DIR, doc.storedFilename)
      if (fullPath.startsWith(env.UPLOAD_DIR) && fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath)
      }
    }

    await Promise.all([
      UserProfile.deleteMany({ userId }),
      HealthReading.deleteMany({ userId }),
      Conversation.deleteMany({ userId }),
      WaterIntake.deleteMany({ userId }),
      SleepRecord.deleteMany({ userId }),
      ActivityRecord.deleteMany({ userId }),
      MealLog.deleteMany({ userId }),
      DietPlan.deleteMany({ userId }),
      LifestyleRoutinePlan.deleteMany({ userId }),
      Medicine.deleteMany({ userId }),
      PrescriptionDocument.deleteMany({ userId }),
      Appointment.deleteMany({ userId }),
      SavedScheme.deleteMany({ userId }),
      SymptomAssessment.deleteMany({ userId }),
      WellnessProgress.deleteMany({ userId }),
      Notification.deleteMany({ userId }),
      WellnessFavorite.deleteMany({ userId }),
      WellnessFlowPlan.deleteMany({ userId }),
      BreathingSession.deleteMany({ userId }),
      PushSubscriptionModel.deleteMany({ userId }),
      ReminderRule.deleteMany({ userId }),
      WhatsAppMessageLog.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ])

    clearAuthCookie(res)
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.id
    await syncMedicineReminders().catch(() => {})

    const [profileDoc, medicines, chats, appointments, prescriptions, savedSchemes, readings, dietPlans, notifications, symptomAssessments, snapshot] =
      await Promise.all([
        UserProfile.findOne({ userId }).lean(),
        Medicine.find({ userId, active: true }).sort({ createdAt: 1 }).lean(),
        Conversation.find({ userId }).sort({ updatedAt: -1 }).limit(30).lean(),
        Appointment.find({ userId }).sort({ date: -1, time: -1 }).lean(),
        PrescriptionDocument.find({ userId }).sort({ uploadedAt: -1 }).lean(),
        SavedScheme.find({ userId }).lean(),
        HealthReading.find({ userId }).sort({ measuredAt: -1 }).limit(50).lean(),
        DietPlan.find({ userId }).sort({ createdAt: -1 }).limit(5).lean(),
        Notification.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
        SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(15).lean(),
        getUserSnapshot(userId),
      ])

    const profile = profileDoc || (await UserProfile.create({ userId, fullName: req.user!.name })).toObject()

    res.json({
      user: req.user,
      onboarded: Boolean(profile.onboarded),
      profile: {
        fullName: profile.fullName || req.user!.name,
        dob: profile.dob || '',
        age: profile.age || '',
        gender: profile.gender || '',
        location: profile.location || '',
        language: profile.language || 'English',
        preferredLanguage: profile.preferredLanguage || 'en',
        height: profile.height || '',
        weight: profile.weight || '',
        bloodGroup: profile.bloodGroup || '',
        bloodPressure: profile.bloodPressure || '',
        bloodSugar: profile.bloodSugar || '',
        heartRate: profile.heartRate || '',
        pulseRate: profile.pulseRate || '',
        bodyTemperature: profile.bodyTemperature || '',
        oxygenSaturation: profile.oxygenSaturation || '',
        allergies: profile.allergies || '',
        conditions: profile.conditions || '',
        medications: profile.medications || '',
        previousSurgeries: profile.previousSurgeries || '',
        food: profile.food || '',
        dietaryRestrictions: profile.dietaryRestrictions || '',
        sleepRoutine: profile.sleepRoutine || '',
        activityLevel: profile.activityLevel || '',
        waterIntake: profile.waterIntake || '',
        waterGoalGlasses: profile.waterGoalGlasses || 8,
        waterGlassMl: profile.waterGlassMl || 250,
        fluidRestrictionEnabled: Boolean(profile.fluidRestrictionEnabled),
        fluidRestrictionNote: profile.fluidRestrictionNote || '',
        sleepScheduleBedtime: profile.sleepScheduleBedtime || '22:30',
        sleepScheduleWakeTime: profile.sleepScheduleWakeTime || '06:30',
        quietHoursStart: profile.quietHoursStart || '22:30',
        quietHoursEnd: profile.quietHoursEnd || '07:00',
        timezone: profile.timezone || 'Asia/Kolkata',
        phone: profile.phone || '',
        email: req.user!.email || '',
        emergencyContactName: profile.emergencyContactName || '',
        emergencyContactPhone: profile.emergencyContactPhone || '',
        emergencyContactRelation: profile.emergencyContactRelation || '',
        goals: profile.goals || [],
        dietProfile: profile.dietProfile || {
          nutritionOnboarded: false,
          preferredCuisine: 'Pan-Indian',
          budget: 'Balanced',
          dislikedFoods: '',
          interactionCount: 0,
          favoriteMeals: [],
        },
        reminderSettings: profile.reminderSettings || {
          hydrationEnabled: false,
          hydrationIntervalMin: 90,
          hydrationStartTime: '08:00',
          hydrationEndTime: '21:00',
          hydrationSound: 'water-drop',
          sleepBedtimeEnabled: false,
          sleepWakeEnabled: false,
          sleepSound: 'soft-chime',
          sleepWakeSound: 'morning-bell',
          medicineAlarmEnabled: true,
          medicineSound: 'medical-beep',
          speakAlerts: true,
        },
        consent: profile.consent || { healthDataGranted: false, aiContextGranted: true, version: '1.0' },
        whatsapp: profile.whatsapp || { optIn: false, phone: '', notifyAppointments: true, notifyMedicines: true },
      },
      medicines: medicines.map((m) => ({
        id: m._id.toString(),
        name: m.name,
        dosage: m.dosage,
        frequency: m.frequency,
        times: m.times,
        instructions: m.instructions,
        startDate: m.startDate,
        endDate: m.endDate || '',
        refillDate: m.refillDate || '',
        remainingDoses: m.remainingDoses ?? null,
        remindersEnabled: m.remindersEnabled,
        prescriptionId: m.prescriptionId ? m.prescriptionId.toString() : undefined,
      })),
      chats: chats.map((c) => ({
        id: c._id.toString(),
        title: c.title,
        language: c.language,
        createdAt: c.createdAt.getTime(),
        messages: c.messages.map((msg: IChatMessage) => ({
          role: msg.role,
          content: msg.content,
          ts: msg.ts,
          attachment: msg.attachment,
          emergencyDetected: msg.emergencyDetected,
        })),
      })),
      appointments: appointments.map((a) => ({
        id: a._id.toString(),
        doctorId: a.doctorSlug,
        doctorDbId: a.doctorId ? a.doctorId.toString() : undefined,
        doctorName: a.doctorName,
        doctorSpecialty: a.doctorSpecialty,
        hospital: a.hospital,
        city: a.city,
        phone: a.phone,
        date: a.date,
        time: a.time,
        mode: a.mode,
        reason: a.reason,
        status: a.status,
        referenceCode: a.referenceCode,
      })),
      prescriptions: prescriptions.map((p) => ({
        id: p._id.toString(),
        name: p.originalName,
        date: p.uploadedAt.toISOString().slice(0, 10),
        category: p.category,
        mimeType: p.mimeType,
        sizeBytes: p.sizeBytes,
        doctorName: p.doctorName || '',
        prescriptionDate: p.prescriptionDate || '',
        specialInstructions: p.specialInstructions || '',
        warnings: p.warnings || [],
        scanStatus: p.scanStatus || 'uploaded',
        confirmedAt: p.confirmedAt ? p.confirmedAt.toISOString() : undefined,
        extractedMedicines: (p.extractedMedicines || []).map((em: Record<string, unknown>) => ({
          name: String(em.name || ''),
          strength: String(em.strength || ''),
          dosage: String(em.dosage || ''),
          frequency: String(em.frequency || 'Daily'),
          timingSlots: Array.isArray(em.timingSlots) ? em.timingSlots : [],
          times: Array.isArray(em.times) ? em.times : [],
          durationDays: typeof em.durationDays === 'number' ? em.durationDays : null,
          instructions: String(em.instructions || ''),
          confidence: em.confidence === 'high' ? 'high' : 'uncertain',
          uncertainFields: Array.isArray(em.uncertainFields) ? em.uncertainFields : [],
          savedMedicineId: em.savedMedicineId ? String(em.savedMedicineId) : undefined,
        })),
      })),
      savedSchemeSlugs: savedSchemes.map((s) => s.schemeSlug),
      healthReadings: readings.map((r) => ({
        id: r._id.toString(),
        type: r.type,
        label: r.label,
        value: r.value,
        unit: r.unit,
        measuredAt: r.measuredAt.toISOString(),
        source: r.source,
        notes: r.notes,
      })),
      dietPlans: dietPlans.map((d) => ({
        id: d._id.toString(),
        date: d.date,
        dietPreference: d.dietPreference,
        dietaryRestrictions: d.dietaryRestrictions,
        goals: d.goals,
        aiGenerated: d.aiGenerated,
        notes: d.notes,
        analysis: d.analysis || undefined,
        meals: d.meals,
      })),
      notifications: notifications.map((n) => ({
        id: n._id.toString(),
        type: n.type,
        title: n.title,
        body: n.body,
        href: n.href,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
      })),
      symptomAssessments: symptomAssessments.map((s) => ({
        id: s._id.toString(),
        view: s.view,
        regions: s.regions,
        symptoms: s.symptoms,
        customDescription: s.customDescription,
        duration: s.duration,
        severity: s.severity,
        painType: s.painType,
        associatedSymptoms: s.associatedSymptoms,
        language: s.language,
        emergencyDetected: s.emergencyDetected,
        report: s.report,
        createdAt: s.createdAt.toISOString(),
      })),
      ...snapshot,
    })
  } catch (err) {
    next(err)
  }
})

export default router
