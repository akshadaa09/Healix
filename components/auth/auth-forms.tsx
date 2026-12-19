'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CheckCircle2, Eye, EyeOff, Loader2, Mail, MailCheck, Phone, Server, Wifi } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Logo } from '@/components/healix/logo'
import { Btn, Field, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch, getConfiguredApiBaseUrl, isNativeMobile, setConfiguredApiBaseUrl, testBackendConnection } from '@/lib/api'
import {
  parseCalendarDate,
  validateDobAndAge,
  validateEmail,
  validatePassword,
  validatePersonName,
  validatePhoneNumber,
} from '@/lib/validation'
import {
  clearRecaptcha,
  isFirebaseClientConfigured,
  mapFirebaseAuthError,
  normalizeIndianMobile,
  sendIndianPhoneOtpUnified,
  signInWithGoogleUnified,
  verifyPhoneOtpUnified,
  type PhoneOtpChallenge,
} from '@/lib/firebase'
import { useApp } from '@/lib/store'

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh w-full overflow-x-clip lg:grid-cols-[1fr_1.05fr]">
      <div className="flex min-w-0 flex-col px-4 py-4 sm:px-6 sm:py-6 md:px-12">
        <div className="safe-area-pt flex flex-wrap items-center justify-between gap-2">
          <Logo />
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              href="/portals"
              className="rounded-full border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-primary transition hover:border-primary/40 sm:px-3"
            >
              Portals
            </Link>
            <LanguageSwitcher compact />
          </div>
        </div>
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-6 sm:gap-8 sm:py-12">
          <div className="flex flex-col gap-2">
            <h1 className="text-display text-3xl text-balance text-primary sm:text-4xl md:text-5xl">{title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
      <div className="relative hidden p-4 lg:block">
        <div className="relative h-full overflow-hidden rounded-[2.5rem]">
          <Image src="/images/auth.png" alt="A doctor kindly speaking with an elderly patient" fill priority sizes="50vw" className="object-cover" />
          <div className="absolute inset-x-6 bottom-6 rounded-3xl bg-card/90 p-6 backdrop-blur">
            <p className="font-serif text-2xl leading-snug text-primary text-balance">
              “Healix reminded me of my mother’s tablets and found a scheme we didn’t know we qualified for.”
            </p>
            <p className="mt-3 text-sm text-muted-foreground">Rekha, caregiver · Nashik</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function PasswordInput({
  id,
  value,
  onChange,
  invalid,
  autoComplete,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  invalid?: boolean
  autoComplete: string
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} pr-11`}
        aria-invalid={invalid}
        autoComplete={autoComplete}
        required
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  )
}

function ServerConnectionPanel({ forceOpen = false }: { forceOpen?: boolean }) {
  const { tr } = useApp()
  const [native, setNative] = useState(false)
  const [open, setOpen] = useState(false)
  const [currentUrl, setCurrentUrl] = useState('')
  const [draftUrl, setDraftUrl] = useState('')
  const [checking, setChecking] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    const isNat = isNativeMobile()
    setNative(isNat)
    const base = getConfiguredApiBaseUrl()
    setCurrentUrl(base || (typeof window !== 'undefined' ? window.location.origin : ''))
    setDraftUrl(base)
  }, [])

  useEffect(() => {
    if (forceOpen) setOpen(true)
  }, [forceOpen])

  if (!native && !forceOpen && !open) return null

  async function handleSaveAndTest(nextUrl?: string) {
    const raw = nextUrl !== undefined ? nextUrl : draftUrl
    const applied = setConfiguredApiBaseUrl(raw || null)
    setCurrentUrl(applied || (typeof window !== 'undefined' ? window.location.origin : ''))
    setDraftUrl(applied)
    setChecking(true)
    const check = await testBackendConnection(applied)
    setChecking(false)
    if (check.ok) {
      setStatus({
        ok: true,
        message: check.dbConnected
          ? `${tr('Connected to HEALIX server')} (${check.url})`
          : `${tr('Server reachable')} (${check.url})`,
      })
      toast.success(tr('Server connection verified'))
    } else {
      setStatus({ ok: false, message: check.error || tr('Server unreachable') })
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card/80 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-muted-foreground">
          <Server className="size-3.5 shrink-0 text-primary" />
          <span className="truncate">
            {tr('API Server')}: <strong className="text-foreground">{currentUrl || 'Same origin'}</strong>
          </span>
        </span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="cursor-pointer font-medium text-primary hover:underline"
        >
          {open ? tr('Hide') : tr('Configure')}
        </button>
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-2 border-t border-border/70 pt-3">
          <p className="leading-relaxed text-muted-foreground">
            {tr('Emulator uses http://10.0.2.2:4000. On a physical phone over Wi-Fi, enter your PC IP (e.g. http://192.168.1.3:4000) or Render HTTPS URL.')}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="http://10.0.2.2:4000"
              aria-label="Backend Server URL"
              className={`${inputClass} h-9 flex-1 text-xs`}
            />
            <Btn type="button" size="sm" disabled={checking} onClick={() => void handleSaveAndTest()}>
              {checking ? <Loader2 className="size-3.5 animate-spin" /> : <Wifi className="size-3.5" />}
              {tr('Test & Save')}
            </Btn>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleSaveAndTest('http://10.0.2.2:4000')}
              className="rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/40"
            >
              Emulator (10.0.2.2:4000)
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAndTest('')}
              className="rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/40"
            >
              Reset default
            </button>
          </div>
          {status && (
            <p className={status.ok ? 'font-medium text-primary' : 'font-medium text-destructive'}>{status.message}</p>
          )}
        </div>
      )}
    </div>
  )
}

function FirebaseAuthBlock({
  displayName,
  onSuccess,
  onSwitchToEmail,
}: {
  displayName?: string
  onSuccess?: () => void
  onSwitchToEmail?: () => void
}) {
  const { tr, loginWithFirebase } = useApp()
  const recaptchaId = useId().replace(/:/g, '')
  const containerDomId = `healix-recaptcha-${recaptchaId}`

  const [googleBusy, setGoogleBusy] = useState(false)
  const [phoneStep, setPhoneStep] = useState<'phone' | 'otp'>('phone')
  const [phoneInput, setPhoneInput] = useState('')
  const [otpInput, setOtpInput] = useState('')
  const [challenge, setChallenge] = useState<PhoneOtpChallenge | null>(null)
  const [otpBusy, setOtpBusy] = useState(false)
  const [resendSeconds, setResendSeconds] = useState(0)
  const [fbError, setFbError] = useState('')
  const [fbInfo, setFbInfo] = useState('')

  useEffect(() => {
    if (resendSeconds <= 0) return
    const tmr = setTimeout(() => setResendSeconds((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(tmr)
  }, [resendSeconds])

  useEffect(() => () => clearRecaptcha(containerDomId), [containerDomId])

  async function handleGoogle() {
    setFbError('')
    setFbInfo('')
    if (!isFirebaseClientConfigured()) {
      setFbError(
        tr('Google Sign-In requires Firebase project keys (NEXT_PUBLIC_FIREBASE_* on web or google-services.json on Android).'),
      )
      return
    }
    setGoogleBusy(true)
    try {
      const res = await signInWithGoogleUnified()
      const backend = await loginWithFirebase(res.idToken, {
        remember: true,
        displayName: displayName || res.displayName,
      })
      if (!backend.ok) {
        setFbError(backend.error)
      } else {
        toast.success(tr('Signed in with Google'))
        onSuccess?.()
      }
    } catch (err) {
      setFbError(mapFirebaseAuthError(err))
    } finally {
      setGoogleBusy(false)
    }
  }

  async function sendOtp(e?: React.FormEvent, resend = false) {
    e?.preventDefault()
    setFbError('')
    setFbInfo('')
    if (resend) setOtpInput('')
    const normalized = normalizeIndianMobile(phoneInput)
    if (!normalized) {
      setFbError(tr('Enter a valid 10-digit Indian mobile number (or +country code for Firebase test numbers).'))
      return
    }
    if (!isFirebaseClientConfigured()) {
      setFbError(
        tr('Mobile SMS OTP requires Firebase Phone Auth keys (NEXT_PUBLIC_FIREBASE_* on web or google-services.json on Android).'),
      )
      return
    }

    setOtpBusy(true)
    try {
      const nextChallenge = await sendIndianPhoneOtpUnified(normalized, containerDomId, { resend })
      if (nextChallenge.kind === 'native-instant') {
        const backend = await loginWithFirebase(nextChallenge.idToken, {
          remember: true,
          displayName: displayName || nextChallenge.displayName,
        })
        if (!backend.ok) setFbError(backend.error)
        else {
          toast.success(tr('Mobile number verified'))
          onSuccess?.()
        }
        return
      }
      setChallenge(nextChallenge)
      setPhoneStep('otp')
      setResendSeconds(60)
      setFbInfo(`${tr('6-digit SMS OTP sent to')} ${normalized}`)
    } catch (err) {
      setFbError(mapFirebaseAuthError(err))
    } finally {
      setOtpBusy(false)
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault()
    setFbError('')
    if (!challenge) return
    const cleanOtp = otpInput.replace(/\D/g, '')
    if (cleanOtp.length !== 6) {
      setFbError(tr('Please enter the 6-digit OTP received via SMS.'))
      return
    }
    setOtpBusy(true)
    try {
      const verified = await verifyPhoneOtpUnified(challenge, cleanOtp)
      const backend = await loginWithFirebase(verified.idToken, {
        remember: true,
        displayName: displayName || verified.displayName,
      })
      if (!backend.ok) {
        setFbError(backend.error)
      } else {
        toast.success(tr('Mobile number verified & signed in'))
        onSuccess?.()
      }
    } catch (err) {
      setFbError(mapFirebaseAuthError(err))
    } finally {
      setOtpBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Btn type="button" variant="outline" size="lg" disabled={googleBusy || otpBusy} onClick={handleGoogle} className="w-full">
        {googleBusy ? <Loader2 className="animate-spin" /> : <GoogleIcon />}
        {tr('Continue with Google')}
      </Btn>

      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
          <Phone className="size-3.5" /> {tr('Indian Mobile Number (+91) · SMS OTP')}
        </div>

        {phoneStep === 'phone' ? (
          <form onSubmit={sendOtp} className="flex flex-col gap-3" noValidate>
            <div className="flex items-center gap-2">
              {!phoneInput.trim().startsWith('+') && (
                <span className="flex h-11 shrink-0 items-center rounded-xl border border-input bg-muted px-3.5 text-sm font-semibold text-primary">
                  +91
                </span>
              )}
              <input
                type="tel"
                inputMode="tel"
                maxLength={16}
                value={phoneInput}
                onChange={(e) => {
                  const v = e.target.value
                  const cleaned = v.startsWith('+')
                    ? `+${v.slice(1).replace(/\D/g, '').slice(0, 15)}`
                    : v.replace(/\D/g, '').slice(0, 12)
                  setPhoneInput(cleaned)
                }}
                placeholder={tr('10-digit number (or +country code)')}
                aria-label="Mobile number"
                className={inputClass}
              />
            </div>
            <Btn type="submit" variant="secondary" disabled={otpBusy || googleBusy} className="w-full">
              {otpBusy && <Loader2 className="animate-spin" />}
              {tr('Send 6-Digit SMS OTP')}
            </Btn>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="flex flex-col gap-3" noValidate>
            {fbInfo && (
              <p className="flex items-center gap-1.5 rounded-xl bg-secondary/50 px-3 py-2 text-xs font-medium text-primary">
                <CheckCircle2 className="size-3.5 shrink-0" /> {fbInfo}
              </p>
            )}
            <Field label={tr('Enter 6-digit OTP')} htmlFor={`otp-${recaptchaId}`}>
              <input
                id={`otp-${recaptchaId}`}
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="● ● ● ● ● ●"
                className={`${inputClass} text-center font-mono text-lg tracking-[0.45em]`}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Btn type="submit" disabled={otpBusy || otpInput.length !== 6} className="flex-1">
                {otpBusy && <Loader2 className="animate-spin" />}
                {tr('Verify OTP & Continue')}
              </Btn>
              <Btn
                type="button"
                variant="outline"
                disabled={resendSeconds > 0 || otpBusy}
                onClick={() => void sendOtp(undefined, true)}
              >
                {resendSeconds > 0 ? `${tr('Resend')} (${resendSeconds}s)` : tr('Resend OTP')}
              </Btn>
            </div>
            <button
              type="button"
              onClick={() => {
                setPhoneStep('phone')
                setOtpInput('')
                setChallenge(null)
                setFbError('')
              }}
              className="self-start text-xs font-medium text-primary hover:underline"
            >
              {tr('Change mobile number')}
            </button>
          </form>
        )}
      </div>

      {fbError && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-destructive/10 px-4 py-3 text-xs leading-relaxed text-destructive">
          <p>{fbError}</p>
          {onSwitchToEmail && (
            <button
              type="button"
              onClick={onSwitchToEmail}
              className="self-start font-semibold text-primary underline underline-offset-4"
            >
              {tr('Use Email & Password instead')} →
            </button>
          )}
        </div>
      )}
      <div id={containerDomId} />
    </div>
  )
}

export function LoginForm() {
  const { t, tr, login, session, data, hydrated } = useApp()
  const router = useRouter()
  const params = useSearchParams()
  const next = params.get('next')
  const [authTab, setAuthTab] = useState<'mobile_google' | 'email'>('mobile_google')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [networkIssue, setNetworkIssue] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (hydrated && session && data) {
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'
      router.replace(data.onboarded ? safeNext : '/onboarding')
    }
  }, [hydrated, session, data, next, router])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setNetworkIssue(false)
    const emailRes = validateEmail(email, { required: true })
    if (!emailRes.ok) return setError(emailRes.error || t('auth.errEmail'))
    if (!password) return setError(t('auth.errPassword'))
    setLoading(true)
    const res = await login(emailRes.normalized!, password, remember)
    if (!res.ok) {
      setError(res.error)
      if (/cannot connect|timed out|unreachable|server/i.test(res.error)) setNetworkIssue(true)
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Tabs
        tabs={[
          { id: 'mobile_google' as const, label: tr('Google & Mobile OTP') },
          { id: 'email' as const, label: tr('Email & Password') },
        ]}
        value={authTab}
        onChange={setAuthTab}
        className="w-full [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2 [&>button]:text-xs sm:[&>button]:px-4 sm:[&>button]:text-sm"
      />

      {authTab === 'mobile_google' ? (
        <FirebaseAuthBlock onSwitchToEmail={() => setAuthTab('email')} />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label={t('auth.email')} htmlFor="email">
            <div className="relative">
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`${inputClass} pr-10`}
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
              <Mail className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </Field>
          <Field label={t('auth.password')} htmlFor="password">
            <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <label className="flex cursor-pointer items-center gap-2 text-foreground">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              {t('auth.remember')}
            </label>
            <Link href="/forgot-password" className="font-medium text-primary underline-offset-4 hover:underline">
              {t('auth.forgot')}
            </Link>
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <Btn type="submit" size="lg" disabled={loading} className="mt-1 w-full">
            {loading && <Loader2 className="animate-spin" />}
            {t('auth.login')}
          </Btn>
        </form>
      )}

      <ServerConnectionPanel forceOpen={networkIssue} />

      <p className="text-center text-sm text-muted-foreground">
        {t('auth.noAccount')}{' '}
        <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.signup')}
        </Link>
      </p>
    </div>
  )
}

export function SignupForm() {
  const { t, tr, signup, session, data, hydrated } = useApp()
  const router = useRouter()
  const [authTab, setAuthTab] = useState<'mobile_google' | 'email'>('mobile_google')
  const [form, setForm] = useState({
    name: '',
    phoneNumber: '',
    dob: '',
    age: '',
    email: '',
    password: '',
    confirm: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [networkIssue, setNetworkIssue] = useState(false)
  const [loading, setLoading] = useState(false)

  // Contact verification states during signup (email code OR Firebase phone OTP)
  const signupRecaptchaRaw = useId().replace(/:/g, '')
  const signupRecaptchaDomId = `healix-signup-recaptcha-${signupRecaptchaRaw}`
  const [emailOtpSending, setEmailOtpSending] = useState(false)
  const [emailOtpVerifying, setEmailOtpVerifying] = useState(false)
  const [emailOtpSent, setEmailOtpSent] = useState(false)
  const [emailOtpCode, setEmailOtpCode] = useState('')
  const [devEmailCode, setDevEmailCode] = useState<string | null>(null)
  const [verifiedEmail, setVerifiedEmail] = useState('')
  const [emailVerificationToken, setEmailVerificationToken] = useState('')

  const [phoneChallenge, setPhoneChallenge] = useState<PhoneOtpChallenge | null>(null)
  const [phoneOtpSending, setPhoneOtpSending] = useState(false)
  const [phoneOtpVerifying, setPhoneOtpVerifying] = useState(false)
  const [phoneOtpCode, setPhoneOtpCode] = useState('')
  const [verifiedPhone, setVerifiedPhone] = useState('')
  const [firebasePhoneIdToken, setFirebasePhoneIdToken] = useState('')

  const set = (k: keyof typeof form) => (v: string) => {
    setErrors((prev) => {
      const nextErr = { ...prev }
      delete nextErr[k]
      delete nextErr.verification
      return nextErr
    })
    setFormError('')
    setForm((f) => ({ ...f, [k]: v }))
    if (k === 'email') {
      setEmailOtpSent(false)
      setEmailOtpCode('')
      setDevEmailCode(null)
      setVerifiedEmail('')
      setEmailVerificationToken('')
    }
    if (k === 'phoneNumber') {
      setPhoneChallenge(null)
      setPhoneOtpCode('')
      setVerifiedPhone('')
      setFirebasePhoneIdToken('')
    }
  }

  useEffect(() => {
    if (hydrated && session && data) {
      router.replace(data.onboarded ? '/dashboard' : '/onboarding')
    }
  }, [hydrated, session, data, router])

  useEffect(() => () => clearRecaptcha(signupRecaptchaDomId), [signupRecaptchaDomId])

  function onDobChange(dobVal: string) {
    setErrors((prev) => {
      const nextErr = { ...prev }
      delete nextErr.dob
      delete nextErr.age
      return nextErr
    })
    let nextAge = form.age
    const dt = parseCalendarDate(dobVal)
    if (dt) {
      const now = new Date()
      let years = now.getUTCFullYear() - dt.getUTCFullYear()
      const mDiff = now.getUTCMonth() - dt.getUTCMonth()
      if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dt.getUTCDate())) years -= 1
      if (years >= 1 && years <= 120) nextAge = String(years)
    }
    setForm((f) => ({ ...f, dob: dobVal, age: nextAge }))
  }

  async function sendEmailVerificationCode() {
    setFormError('')
    const emailRes = validateEmail(form.email, { required: true })
    if (!emailRes.ok) {
      setErrors((e) => ({ ...e, email: emailRes.error || t('auth.errEmail') }))
      return
    }
    setEmailOtpSending(true)
    try {
      const res = await apiFetch<{ ok: boolean; email: string; devCode?: string }>('/api/auth/email/send-code', {
        method: 'POST',
        json: { email: emailRes.normalized },
      })
      setEmailOtpSent(true)
      setDevEmailCode(res.devCode || null)
      toast.success(tr('Verification code ready for your email'))
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : tr('Could not send email verification code.')
      setErrors((e) => ({ ...e, email: msg }))
      if (/cannot connect|timed out|unreachable|server/i.test(msg)) setNetworkIssue(true)
    } finally {
      setEmailOtpSending(false)
    }
  }

  async function verifyEmailVerificationCode() {
    const emailRes = validateEmail(form.email, { required: true })
    if (!emailRes.ok) {
      setErrors((e) => ({ ...e, email: emailRes.error || t('auth.errEmail') }))
      return
    }
    const cleanCode = emailOtpCode.replace(/\D/g, '')
    if (cleanCode.length !== 6) {
      setErrors((e) => ({ ...e, verification: tr('Enter the 6-digit email verification code.') }))
      return
    }
    setEmailOtpVerifying(true)
    try {
      const res = await apiFetch<{ ok: boolean; verified: boolean; email: string; emailVerificationToken?: string }>(
        '/api/auth/email/verify-code',
        {
          method: 'POST',
          json: { email: emailRes.normalized, code: cleanCode },
        },
      )
      if (res.verified && res.emailVerificationToken) {
        setVerifiedEmail(res.email)
        setEmailVerificationToken(res.emailVerificationToken)
        setErrors((e) => {
          const n = { ...e }
          delete n.verification
          return n
        })
        toast.success(tr('Email verified successfully'))
      }
    } catch (err) {
      setErrors((e) => ({
        ...e,
        verification: err instanceof ApiError ? err.message : tr('Invalid verification code.'),
      }))
    } finally {
      setEmailOtpVerifying(false)
    }
  }

  async function sendSignupPhoneOtp() {
    setFormError('')
    const phoneRes = validatePhoneNumber(form.phoneNumber, { required: true, label: 'Mobile number' })
    if (!phoneRes.ok || !phoneRes.normalized) {
      setErrors((e) => ({ ...e, phoneNumber: phoneRes.error || tr('Enter a valid mobile number.') }))
      return
    }
    if (!isFirebaseClientConfigured()) {
      setErrors((e) => ({
        ...e,
        verification: tr('SMS OTP is unavailable on this build. Please verify your Email using the 6-digit code instead.'),
      }))
      return
    }
    setPhoneOtpSending(true)
    try {
      const ch = await sendIndianPhoneOtpUnified(phoneRes.normalized, signupRecaptchaDomId)
      if (ch.kind === 'native-instant') {
        setVerifiedPhone(phoneRes.normalized)
        setFirebasePhoneIdToken(ch.idToken)
        toast.success(tr('Mobile number verified'))
        return
      }
      setPhoneChallenge(ch)
      toast.success(`${tr('6-digit SMS OTP sent to')} ${phoneRes.normalized}`)
    } catch (err) {
      setErrors((e) => ({ ...e, verification: mapFirebaseAuthError(err) }))
    } finally {
      setPhoneOtpSending(false)
    }
  }

  async function verifySignupPhoneOtp() {
    if (!phoneChallenge) return
    const phoneRes = validatePhoneNumber(form.phoneNumber, { required: true, label: 'Mobile number' })
    if (!phoneRes.ok || !phoneRes.normalized) return
    const cleanOtp = phoneOtpCode.replace(/\D/g, '')
    if (cleanOtp.length !== 6) {
      setErrors((e) => ({ ...e, verification: tr('Enter the 6-digit SMS OTP.') }))
      return
    }
    setPhoneOtpVerifying(true)
    try {
      const verified = await verifyPhoneOtpUnified(phoneChallenge, cleanOtp)
      setVerifiedPhone(phoneRes.normalized)
      setFirebasePhoneIdToken(verified.idToken)
      setErrors((e) => {
        const n = { ...e }
        delete n.verification
        return n
      })
      toast.success(tr('Mobile number verified'))
    } catch (err) {
      setErrors((e) => ({ ...e, verification: mapFirebaseAuthError(err) }))
    } finally {
      setPhoneOtpVerifying(false)
    }
  }

  const strength = [/.{8,}/, /[A-Za-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(form.password)).length

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')
    setNetworkIssue(false)
    const nameRes = validatePersonName(form.name, { label: 'Full name', required: true })
    const phoneRes = validatePhoneNumber(form.phoneNumber, { required: true, label: 'Mobile number' })
    const dobAgeRes = validateDobAndAge(form.dob, form.age)
    const emailRes = validateEmail(form.email, { required: true })
    const passRes = validatePassword(form.password)
    const errs: Record<string, string> = {}
    if (!nameRes.ok) errs.name = nameRes.error || t('auth.errName')
    if (!phoneRes.ok) errs.phoneNumber = phoneRes.error || tr('Mobile number is required.')
    if (!form.dob.trim()) errs.dob = tr('Date of birth is required.')
    else if (!dobAgeRes.ok && dobAgeRes.dobError) errs.dob = dobAgeRes.dobError
    if (!form.age.trim()) errs.age = tr('Age is required.')
    else if (!dobAgeRes.ok && dobAgeRes.ageError) errs.age = dobAgeRes.ageError
    if (!emailRes.ok) errs.email = emailRes.error || t('auth.errEmail')
    if (!passRes.ok) errs.password = passRes.error || t('auth.errPasswordLen')
    if (form.confirm !== form.password) errs.confirm = t('auth.errPasswordMatch')

    const emailIsVerified = Boolean(emailVerificationToken && verifiedEmail === emailRes.normalized)
    const phoneIsVerified = Boolean(firebasePhoneIdToken && verifiedPhone === phoneRes.normalized)
    if (Object.keys(errs).length === 0 && !emailIsVerified && !phoneIsVerified) {
      errs.verification = tr('Please verify either your Email (6-digit code) or Mobile Number (SMS OTP) before creating your account.')
    }

    setErrors(errs)
    if (Object.keys(errs).length) return

    setLoading(true)
    const res = await signup({
      name: nameRes.normalized!,
      email: emailRes.normalized!,
      phoneNumber: phoneRes.normalized!,
      dob: form.dob.trim(),
      age: form.age.trim(),
      password: form.password,
      ...(emailIsVerified ? { emailVerificationToken } : {}),
      ...(phoneIsVerified ? { firebasePhoneIdToken } : {}),
    })
    if (!res.ok) {
      if (/already exists/i.test(res.error)) {
        if (/mobile|phone/i.test(res.error)) setErrors({ phoneNumber: res.error })
        else setErrors({ email: res.error })
      } else {
        setFormError(res.error)
      }
      if (/cannot connect|timed out|unreachable|server/i.test(res.error)) setNetworkIssue(true)
      setLoading(false)
      return
    }
    router.replace('/onboarding')
  }

  const normalizedEnteredEmail = validateEmail(form.email, { required: false }).normalized || ''
  const normalizedEnteredPhone = validatePhoneNumber(form.phoneNumber, { required: false }).normalized || ''
  const isEmailVerified = Boolean(emailVerificationToken && verifiedEmail && verifiedEmail === normalizedEnteredEmail)
  const isPhoneVerified = Boolean(firebasePhoneIdToken && verifiedPhone && verifiedPhone === normalizedEnteredPhone)

  return (
    <div className="flex flex-col gap-5">
      <Tabs
        tabs={[
          { id: 'mobile_google' as const, label: tr('Google & Mobile OTP') },
          { id: 'email' as const, label: tr('Email & Password') },
        ]}
        value={authTab}
        onChange={setAuthTab}
        className="w-full [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2 [&>button]:text-xs sm:[&>button]:px-4 sm:[&>button]:text-sm"
      />

      {authTab === 'mobile_google' ? (
        <FirebaseAuthBlock onSuccess={() => router.replace('/onboarding')} onSwitchToEmail={() => setAuthTab('email')} />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <p className="text-xs text-muted-foreground">
            {tr('All fields marked with * are required. Verify your Email or Mobile Number to continue.')}
          </p>
          <Field label={`${t('auth.fullName')} *`} htmlFor="name" error={errors.name}>
            <input id="name" value={form.name} onChange={(e) => set('name')(e.target.value)} className={inputClass} autoComplete="name" aria-invalid={!!errors.name} required />
          </Field>

          <Field label={`${tr('Mobile Number')} *`} htmlFor="signup-phone" error={errors.phoneNumber}>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="signup-phone"
                type="tel"
                inputMode="tel"
                value={form.phoneNumber}
                onChange={(e) => set('phoneNumber')(e.target.value)}
                placeholder="+91 98765 43210"
                className={`${inputClass} min-w-0 flex-1`}
                autoComplete="tel"
                aria-invalid={!!errors.phoneNumber}
                required
              />
              {isPhoneVerified ? (
                <span className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary">
                  <CheckCircle2 className="size-4" /> {tr('Verified')}
                </span>
              ) : (
                isFirebaseClientConfigured() && (
                  <Btn type="button" variant="outline" size="sm" disabled={phoneOtpSending} onClick={sendSignupPhoneOtp} className="h-11 shrink-0 rounded-xl px-3">
                    {phoneOtpSending && <Loader2 className="animate-spin" />}
                    {tr('Verify OTP')}
                  </Btn>
                )
              )}
            </div>
            {phoneChallenge && !isPhoneVerified && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-secondary/40 p-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={phoneOtpCode}
                  onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={tr('6-digit SMS OTP')}
                  className={`${inputClass} h-9 flex-1 font-mono tracking-widest`}
                />
                <Btn type="button" size="sm" disabled={phoneOtpVerifying || phoneOtpCode.length !== 6} onClick={verifySignupPhoneOtp}>
                  {phoneOtpVerifying && <Loader2 className="animate-spin" />}
                  {tr('Confirm')}
                </Btn>
              </div>
            )}
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={`${tr('Date of Birth')} *`} htmlFor="signup-dob" error={errors.dob}>
              <input
                id="signup-dob"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={form.dob}
                onChange={(e) => onDobChange(e.target.value)}
                className={inputClass}
                aria-invalid={!!errors.dob}
                required
              />
            </Field>
            <Field label={`${tr('Age')} *`} htmlFor="signup-age" error={errors.age}>
              <input
                id="signup-age"
                inputMode="numeric"
                maxLength={3}
                value={form.age}
                onChange={(e) => set('age')(e.target.value.replace(/\D/g, '').slice(0, 3))}
                placeholder="e.g. 28"
                className={inputClass}
                aria-invalid={!!errors.age}
                required
              />
            </Field>
          </div>

          <Field label={`${t('auth.email')} *`} htmlFor="email" error={errors.email}>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => set('email')(e.target.value)}
                className={`${inputClass} min-w-0 flex-1`}
                autoComplete="email"
                aria-invalid={!!errors.email}
                required
              />
              {isEmailVerified ? (
                <span className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary">
                  <CheckCircle2 className="size-4" /> {tr('Verified')}
                </span>
              ) : (
                <Btn type="button" variant="outline" size="sm" disabled={emailOtpSending} onClick={sendEmailVerificationCode} className="h-11 shrink-0 rounded-xl px-3">
                  {emailOtpSending && <Loader2 className="animate-spin" />}
                  {emailOtpSent ? tr('Resend Code') : tr('Verify Email')}
                </Btn>
              )}
            </div>
            {emailOtpSent && !isEmailVerified && (
              <div className="mt-2 flex flex-col gap-2 rounded-xl border border-border bg-secondary/40 p-3">
                {devEmailCode && (
                  <p className="text-xs text-primary">
                    {tr('Local dev verification code (configure SMTP for live email):')}{' '}
                    <strong className="font-mono tracking-wider">{devEmailCode}</strong>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={tr('Enter 6-digit email code')}
                    className={`${inputClass} h-9 flex-1 font-mono tracking-widest`}
                  />
                  <Btn type="button" size="sm" disabled={emailOtpVerifying || emailOtpCode.length !== 6} onClick={verifyEmailVerificationCode}>
                    {emailOtpVerifying && <Loader2 className="animate-spin" />}
                    {tr('Verify Code')}
                  </Btn>
                </div>
              </div>
            )}
          </Field>

          {errors.verification && (
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
              {errors.verification}
            </p>
          )}

          <Field label={`${t('auth.password')} *`} htmlFor="password" error={errors.password} hint={tr('Minimum 8 characters with at least 1 letter and 1 number.')}>
            <PasswordInput id="password" value={form.password} onChange={set('password')} invalid={!!errors.password} autoComplete="new-password" />
            <div className="flex gap-1.5 pt-1" aria-label={`Password strength ${strength} of 4`}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-1 flex-1 rounded-full ${i < strength ? (strength > 2 ? 'bg-primary' : 'bg-accent') : 'bg-muted'}`} />
              ))}
            </div>
          </Field>
          <Field label={`${t('auth.confirmPassword')} *`} htmlFor="confirm" error={errors.confirm}>
            <PasswordInput id="confirm" value={form.confirm} onChange={set('confirm')} invalid={!!errors.confirm} autoComplete="new-password" />
          </Field>
          {formError && (
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          <Btn type="submit" size="lg" disabled={loading} className="mt-1 w-full">
            {loading && <Loader2 className="animate-spin" />}
            {t('auth.signup')}
          </Btn>
          <div id={signupRecaptchaDomId} />
        </form>
      )}

      <ServerConnectionPanel forceOpen={networkIssue} />

      <p className="text-center text-sm text-muted-foreground">
        {t('auth.haveAccount')}{' '}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.login')}
        </Link>
      </p>
    </div>
  )
}

export function ForgotForm() {
  const { t } = useApp()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null)

  if (sent)
    return (
      <div className="flex flex-col items-start gap-4 rounded-3xl bg-secondary p-6">
        <MailCheck className="size-8 text-primary" aria-hidden="true" />
        <p className="leading-relaxed text-foreground">
          {t('auth.resetSentPrefix')} <strong>{email}</strong>, {t('auth.resetSentSuffix')}
        </p>
        {devResetUrl && (
          <div className="w-full rounded-2xl border border-border bg-card p-3 text-xs">
            <p className="mb-1 font-medium text-primary">Local development reset link (no SMTP configured):</p>
            <Link href={devResetUrl.replace(/^https?:\/\/[^/]+/, '')} className="break-all text-primary underline">
              {devResetUrl}
            </Link>
          </div>
        )}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.backToLogin')}
        </Link>
      </div>
    )

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const emCheck = validateEmail(email, { required: true })
    if (!emCheck.ok) return setError(emCheck.error || t('auth.errEmail'))
    setLoading(true)
    try {
      const res = await apiFetch<{ ok: boolean; devResetUrl?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        json: { email: emCheck.normalized! },
      })
      if (res.devResetUrl) setDevResetUrl(res.devResetUrl)
      setSent(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to request password reset.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t('auth.email')} htmlFor="email" error={error}>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} autoComplete="email" aria-invalid={!!error} required />
      </Field>
      <Btn type="submit" size="lg" disabled={loading} className="w-full">
        {loading && <Loader2 className="animate-spin" />}
        {t('auth.sendLink')}
      </Btn>
      <Link href="/login" className="text-center text-sm font-medium text-primary underline-offset-4 hover:underline">
        {t('auth.backToLogin')}
      </Link>
    </form>
  )
}

export function ResetPasswordForm() {
  const { t } = useApp()
  const params = useSearchParams()
  const router = useRouter()
  const token = params.get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!token) return setError('Missing reset token. Please use the link from your reset request.')
    const passCheck = validatePassword(password)
    if (!passCheck.ok) return setError(passCheck.error || t('auth.errPasswordLen'))
    if (password !== confirm) return setError(t('auth.errPasswordMatch'))

    setLoading(true)
    try {
      await apiFetch('/api/auth/reset-password', { method: 'POST', json: { token, password } })
      toast.success('Password updated', { description: 'You can now log in with your new password.' })
      router.replace('/login')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reset password.')
      setLoading(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t('auth.password')} htmlFor="new-password">
        <PasswordInput id="new-password" value={password} onChange={setPassword} autoComplete="new-password" />
      </Field>
      <Field label={t('auth.confirmPassword')} htmlFor="confirm-new-password" error={error}>
        <PasswordInput id="confirm-new-password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      </Field>
      <Btn type="submit" size="lg" disabled={loading} className="w-full">
        {loading && <Loader2 className="animate-spin" />}
        {t('auth.resetAction')}
      </Btn>
      <Link href="/login" className="text-center text-sm font-medium text-primary underline-offset-4 hover:underline">
        {t('auth.backToLogin')}
      </Link>
    </form>
  )
}
