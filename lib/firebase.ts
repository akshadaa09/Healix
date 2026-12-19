'use client'

import { Capacitor } from '@capacitor/core'
import { FirebaseAuthentication } from '@capacitor-firebase/authentication'
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut as firebaseWebSignOut,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth'

const firebaseConfig = {
  apiKey: (process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '').trim(),
  authDomain: (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '').trim(),
}

export function isFirebaseClientConfigured(): boolean {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    // Native Android reads Firebase options from android/app/google-services.json
    return true
  }
  return Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId)
}

function getWebFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) return getApp()
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId || !firebaseConfig.appId) {
    throw new Error(
      'Firebase Web SDK is not configured. Add NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, NEXT_PUBLIC_FIREBASE_PROJECT_ID, and NEXT_PUBLIC_FIREBASE_APP_ID.',
    )
  }
  return initializeApp(firebaseConfig)
}

export function getWebAuth(): Auth {
  return getAuth(getWebFirebaseApp())
}

export function normalizeIndianMobile(raw: string): string | null {
  const trimmed = (raw || '').trim()
  if (trimmed.startsWith('+')) {
    const clean = `+${trimmed.slice(1).replace(/\D/g, '')}`
    return /^\+[1-9]\d{6,14}$/.test(clean) ? clean : null
  }
  const digits = trimmed.replace(/\D/g, '').replace(/^0+/, '')
  const ten = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits
  if (!/^[1-9]\d{9}$/.test(ten)) return null
  return `+91${ten}`
}

export function mapFirebaseAuthError(err: unknown): string {
  const code = String((err as { code?: string | number })?.code ?? '')
  const msg = err instanceof Error ? err.message : String(err || '')
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || /cancel/i.test(msg)) {
    return 'Sign-in was cancelled. You can try again anytime.'
  }
  if (code === 'auth/popup-blocked') {
    return 'Browser blocked the Google sign-in popup. Please allow popups and try again.'
  }
  if (code === '10' || code === '12500' || /\b10:|DEVELOPER_ERROR|12500/i.test(msg)) {
    return 'Google Sign-In requires your Android SHA-1 & SHA-256 fingerprints in Firebase Console for com.healix.health. Use Email & Password below until fingerprints are added.'
  }
  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in method is not enabled yet in Firebase Console Authentication settings.'
  }
  if (code === 'auth/app-not-authorized' || code === 'auth/unauthorized-domain') {
    return 'This Android app or domain is not authorized yet in Firebase Console Authentication.'
  }
  if (code === 'auth/invalid-app-credential' || code === 'auth/captcha-check-failed') {
    return 'App verification failed (reCAPTCHA / Play Integrity). Confirm Phone Sign-In and localhost/SHA-1 are enabled in Firebase Console.'
  }
  if (code === 'auth/invalid-verification-code' || /invalid-verification-code|verification code.*invalid|sms.*invalid/i.test(msg)) {
    return 'Incorrect 6-digit OTP. Please double-check the SMS and try again.'
  }
  if (code === 'auth/code-expired' || code === 'auth/session-expired') {
    return 'This OTP has expired. Please tap Resend OTP to receive a new code.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many OTP or sign-in attempts. Please wait a few minutes before retrying.'
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error communicating with Firebase. Check your internet connection.'
  }
  if (code === 'auth/invalid-phone-number') {
    return 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
  }
  if (code === 'auth/quota-exceeded') {
    return 'SMS quota temporarily reached. Please try Google or email sign-in.'
  }
  if (code === 'auth/credential-already-in-use') {
    return 'This credential is already linked to another HEALIX user.'
  }
  if (/google-services\.json|Default FirebaseApp/i.test(msg)) {
    return 'Firebase is not configured yet for this build. Add Firebase project credentials (or google-services.json on Android).'
  }
  return msg || 'Authentication failed. Please try again.'
}

export async function signInWithGoogleUnified(): Promise<{ idToken: string; displayName?: string }> {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const res = await FirebaseAuthentication.signInWithGoogle()
    const tokenRes = await FirebaseAuthentication.getIdToken({ forceRefresh: true })
    if (!tokenRes.token) throw new Error('Could not obtain verified Google ID token.')
    return { idToken: tokenRes.token, displayName: res.user?.displayName || undefined }
  }

  const auth = getWebAuth()
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const cred = await signInWithPopup(auth, provider)
  const idToken = await cred.user.getIdToken(true)
  return { idToken, displayName: cred.user.displayName || undefined }
}

export type PhoneOtpChallenge =
  | { kind: 'web'; confirmation: ConfirmationResult }
  | { kind: 'native-code'; verificationId: string }
  | { kind: 'native-instant'; idToken: string; displayName?: string }

let activeRecaptcha: RecaptchaVerifier | null = null

export function clearRecaptcha(containerId?: string): void {
  try {
    activeRecaptcha?.clear()
  } catch {
    // ignore cleanup errors
  }
  activeRecaptcha = null
  if (typeof document !== 'undefined' && containerId) {
    const el = document.getElementById(containerId)
    if (el) el.innerHTML = ''
  }
}

export async function sendIndianPhoneOtpUnified(
  e164Phone: string,
  recaptchaContainerId: string,
  opts?: { resend?: boolean },
): Promise<PhoneOtpChallenge> {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    return new Promise<PhoneOtpChallenge>(async (resolve, reject) => {
      let settled = false
      const handles: Array<{ remove: () => Promise<void> }> = []
      let timeoutId: ReturnType<typeof setTimeout> | null = null
      const cleanup = () => {
        if (timeoutId) {
          clearTimeout(timeoutId)
          timeoutId = null
        }
        handles.forEach((h) => void h.remove().catch(() => {}))
      }

      timeoutId = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('SMS verification timed out. Ensure SHA-1/SHA-256 and Phone Sign-In are enabled in Firebase Console, or sign in with Email & Password.'))
      }, 65000)

      try {
        handles.push(
          await FirebaseAuthentication.addListener('phoneCodeSent', (ev) => {
            if (settled) return
            settled = true
            cleanup()
            resolve({ kind: 'native-code', verificationId: ev.verificationId })
          }),
        )
        handles.push(
          await FirebaseAuthentication.addListener('phoneVerificationCompleted', async (ev) => {
            if (settled) return
            settled = true
            cleanup()
            try {
              const tokenRes = await FirebaseAuthentication.getIdToken({ forceRefresh: true })
              if (!tokenRes.token) throw new Error('Missing Firebase ID token after phone verification.')
              resolve({ kind: 'native-instant', idToken: tokenRes.token, displayName: ev.user?.displayName || undefined })
            } catch (err) {
              reject(err)
            }
          }),
        )
        handles.push(
          await FirebaseAuthentication.addListener('phoneVerificationFailed', (ev) => {
            if (settled) return
            settled = true
            cleanup()
            reject(new Error(ev.message || 'SMS verification failed on this device.'))
          }),
        )

        try {
          await FirebaseAuthentication.signInWithPhoneNumber({
            phoneNumber: e164Phone,
            timeout: 60,
            ...(opts?.resend ? { resendCode: true } : {}),
          })
        } catch (firstErr) {
          // If native ForceResendingToken was missing, retry cleanly without resendCode
          if (opts?.resend) {
            await FirebaseAuthentication.signInWithPhoneNumber({
              phoneNumber: e164Phone,
              timeout: 60,
            })
          } else {
            throw firstErr
          }
        }
      } catch (err) {
        if (!settled) {
          settled = true
          cleanup()
          reject(err)
        }
      }
    })
  }

  const auth = getWebAuth()
  clearRecaptcha(recaptchaContainerId)
  const host = typeof document !== 'undefined' ? document.getElementById(recaptchaContainerId) : null
  let recaptchaTarget: string | HTMLElement = recaptchaContainerId
  if (host) {
    const child = document.createElement('div')
    child.id = `${recaptchaContainerId}-${Date.now()}`
    host.appendChild(child)
    recaptchaTarget = child
  }
  const verifier = new RecaptchaVerifier(auth, recaptchaTarget, {
    size: 'invisible',
  })
  activeRecaptcha = verifier
  try {
    const confirmation = await signInWithPhoneNumber(auth, e164Phone, verifier)
    return { kind: 'web', confirmation }
  } catch (err) {
    clearRecaptcha(recaptchaContainerId)
    throw err
  }
}

export async function verifyPhoneOtpUnified(
  challenge: PhoneOtpChallenge,
  sixDigitOtp: string,
): Promise<{ idToken: string; displayName?: string }> {
  if (challenge.kind === 'native-instant') {
    return { idToken: challenge.idToken, displayName: challenge.displayName }
  }
  if (challenge.kind === 'native-code') {
    const res = await FirebaseAuthentication.confirmVerificationCode({
      verificationId: challenge.verificationId,
      verificationCode: sixDigitOtp,
    })
    const tokenRes = await FirebaseAuthentication.getIdToken({ forceRefresh: true })
    if (!tokenRes.token) throw new Error('Failed to verify OTP session token.')
    return { idToken: tokenRes.token, displayName: res.user?.displayName || undefined }
  }

  const cred = await challenge.confirmation.confirm(sixDigitOtp)
  const idToken = await cred.user.getIdToken(true)
  return { idToken, displayName: cred.user.displayName || undefined }
}

export async function signOutFirebaseUnified(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      await FirebaseAuthentication.signOut()
      return
    }
    if (getApps().length > 0) {
      await firebaseWebSignOut(getApp ? getAuth(getApp()) : getWebAuth())
    }
  } catch {
    // ignore signout cleanup issues when unconfigured
  }
}
