'use client'

import { CheckCircle2, Copy, Download, FileText, KeyRound, Loader2, MailCheck, MessageCircle, Plus, Send, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { MedicalInput, GOALS } from '@/components/onboarding/onboarding-flow'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Btn, Card, Chip, CollapsibleCard, Field, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch, downloadApiFile, getStoredToken, resolveApiUrl } from '@/lib/api'
import type { HealthReading, Profile } from '@/lib/health'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'
import {
  validateAddress,
  validateDobAndAge,
  validateEmail,
  validateHealthMetric,
  validatePersonName,
  validatePhoneNumber,
  validatePinCode,
  type HealthMetricKind,
} from '@/lib/validation'

type WhatsAppLogItem = {
  id: string
  category: string
  messageType: string
  messagePreview: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  errorCode?: string
  errorMessage?: string
  createdAt: string
}

export function ProfilePageView() {
  const router = useRouter()
  const { t, tr, lang, data, account, updateProfile, addHealthReading, deleteHealthReading, deleteHealthData, uploadDocument, deletePrescription, refreshMe, logout } = useApp()
  const [tab, setTab] = useState<'profile' | 'readings' | 'privacy'>('profile')
  const [saving, setSaving] = useState(false)
  const [reportUploading, setReportUploading] = useState(false)
  const [summaryBusy, setSummaryBusy] = useState(false)
  const [summaryText, setSummaryText] = useState('')
  const [summaryOpen, setSummaryOpen] = useState(false)

  function readingStatus(type: string, value: string): 'elevated' | 'low' | 'normal' {
    const txt = String(value || '').trim()
    if (type === 'blood_pressure') {
      const m = txt.match(/(\d{2,3})\s*\/\s*(\d{2,3})/)
      if (m) {
        const sys = Number(m[1])
        const dia = Number(m[2])
        if (sys >= 140 || dia >= 90) return 'elevated'
        if (sys < 90 || dia < 60) return 'low'
      }
    } else if (type === 'blood_sugar') {
      const num = parseFloat(txt)
      if (!Number.isNaN(num)) {
        if (num >= 140) return 'elevated'
        if (num < 70) return 'low'
      }
    } else if (type === 'heart_rate') {
      const num = parseFloat(txt)
      if (!Number.isNaN(num)) {
        if (num > 100) return 'elevated'
        if (num < 50) return 'low'
      }
    }
    return 'normal'
  }

  async function generateSummary() {
    setSummaryBusy(true)
    try {
      const res = await apiFetch<{ summary: string }>('/api/profile/summary', {
        method: 'POST',
        json: { lang },
      })
      setSummaryText(res.summary)
      setSummaryOpen(true)
      if (typeof window !== 'undefined' && data?.profile) {
        localStorage.setItem(
          'healix:offlineEmergencyCard',
          JSON.stringify({
            bloodGroup: data.profile.bloodGroup,
            allergies: data.profile.allergies,
            conditions: data.profile.conditions,
            emergencyContactName: data.profile.emergencyContactName,
            emergencyContactPhone: data.profile.emergencyContactPhone,
            updatedAt: new Date().toISOString(),
          }),
        )
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not generate health summary.'))
    } finally {
      setSummaryBusy(false)
    }
  }
  const [readingOpen, setReadingOpen] = useState(false)
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [pwBusy, setPwBusy] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [delPassword, setDelPassword] = useState('')
  const [delBusy, setDelBusy] = useState(false)
  const [readingForm, setReadingForm] = useState<{
    type: HealthReading['type']
    label: string
    value: string
    unit: string
    source: HealthReading['source']
    measuredAt: string
    notes: string
  }>({
    type: 'blood_pressure',
    label: 'Morning reading',
    value: '',
    unit: 'mmHg',
    source: 'self-reported',
    measuredAt: new Date().toISOString().slice(0, 10),
    notes: '',
  })

  // WhatsApp opt-in state
  const [waConfigured, setWaConfigured] = useState<boolean | null>(null)
  const [waPhone, setWaPhone] = useState(data?.profile.whatsapp?.phone || '')
  const [waOptIn, setWaOptIn] = useState(Boolean(data?.profile.whatsapp?.optIn))
  const [waAppt, setWaAppt] = useState(data?.profile.whatsapp?.notifyAppointments ?? true)
  const [waMeds, setWaMeds] = useState(data?.profile.whatsapp?.notifyMedicines ?? true)
  const [waLogs, setWaLogs] = useState<WhatsAppLogItem[]>([])
  const [waSaving, setWaSaving] = useState(false)
  const [waTesting, setWaTesting] = useState(false)

  useEffect(() => {
    if (tab !== 'privacy') return
    apiFetch<{
      configured: boolean
      preferences: { optIn: boolean; phone: string; notifyAppointments: boolean; notifyMedicines: boolean }
      logs: WhatsAppLogItem[]
    }>('/api/whatsapp/status')
      .then((res) => {
        setWaConfigured(res.configured)
        setWaOptIn(res.preferences.optIn)
        setWaPhone(res.preferences.phone)
        setWaAppt(res.preferences.notifyAppointments)
        setWaMeds(res.preferences.notifyMedicines)
        setWaLogs(res.logs || [])
      })
      .catch(() => {})
  }, [tab])

  const [draft, setDraft] = useState<Profile | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [pendingExtremeConfirm, setPendingExtremeConfirm] = useState<string[]>([])
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifySending, setVerifySending] = useState(false)
  const [verifyConfirming, setVerifyConfirming] = useState(false)
  const [verifySent, setVerifySent] = useState(false)
  const [verifyCode, setVerifyCode] = useState('')
  const [devVerifyCode, setDevVerifyCode] = useState<string | null>(null)
  const [verifyErr, setVerifyErr] = useState('')

  if (!data) return null
  const p = draft ?? data.profile
  const isEmailVerified = Boolean(account?.emailVerified)
  const effectiveEmail = (draft?.email !== undefined ? draft.email : account?.email || p.email || '').trim()

  async function sendProfileEmailCode() {
    setVerifyErr('')
    const em = validateEmail(effectiveEmail, { required: true })
    if (!em.ok || !em.normalized) {
      setVerifyErr(em.error || tr('Enter a valid email address first.'))
      return
    }
    setVerifySending(true)
    try {
      const res = await apiFetch<{ ok: boolean; alreadyVerified?: boolean; devCode?: string }>('/api/auth/email/send-code', {
        method: 'POST',
        json: { email: em.normalized },
      })
      if (res.alreadyVerified) {
        await refreshMe()
        toast.success(tr('Your email is already verified.'))
        return
      }
      setVerifyOpen(true)
      setVerifySent(true)
      setDevVerifyCode(res.devCode || null)
      toast.success(tr('Verification code sent to your email'))
    } catch (err) {
      setVerifyErr(err instanceof ApiError ? err.message : tr('Could not send verification code.'))
    } finally {
      setVerifySending(false)
    }
  }

  async function confirmProfileEmailCode() {
    setVerifyErr('')
    const em = validateEmail(effectiveEmail, { required: true })
    if (!em.ok || !em.normalized) {
      setVerifyErr(em.error || tr('Enter a valid email address.'))
      return
    }
    const clean = verifyCode.replace(/\D/g, '')
    if (clean.length !== 6) {
      setVerifyErr(tr('Enter the 6-digit verification code.'))
      return
    }
    setVerifyConfirming(true)
    try {
      await apiFetch('/api/auth/email/verify-code', {
        method: 'POST',
        json: { email: em.normalized, code: clean },
      })
      await refreshMe()
      setDraft(null)
      setVerifyOpen(false)
      setVerifySent(false)
      setVerifyCode('')
      setDevVerifyCode(null)
      toast.success(tr('Email verified successfully. You can now sign in with this email.'))
    } catch (err) {
      setVerifyErr(err instanceof ApiError ? err.message : tr('Verification code is invalid or expired.'))
    } finally {
      setVerifyConfirming(false)
    }
  }
  const set = <K extends keyof Profile>(k: K) => (v: Profile[K]) => {
    setFieldErrors((prev) => {
      if (!prev[String(k)]) return prev
      const next = { ...prev }
      delete next[String(k)]
      return next
    })
    setPendingExtremeConfirm([])
    setDraft({ ...p, [k]: v })
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}

    const nameRes = validatePersonName(p.fullName, { label: 'Full name', required: true })
    if (!nameRes.ok) errs.fullName = nameRes.error || 'Enter a valid full name.'

    if (p.phone) {
      const phRes = validatePhoneNumber(p.phone, { required: false, label: 'Mobile number' })
      if (!phRes.ok) errs.phone = phRes.error || 'Enter a valid mobile number.'
    }
    if (p.email) {
      const emRes = validateEmail(p.email, { required: false })
      if (!emRes.ok) errs.email = emRes.error || 'Enter a valid email address.'
    }
    const dobAgeRes = validateDobAndAge(p.dob, p.age)
    if (!dobAgeRes.ok) {
      if (dobAgeRes.dobError) errs.dob = dobAgeRes.dobError
      if (dobAgeRes.ageError) errs.age = dobAgeRes.ageError
    }
    if (p.address) {
      const adRes = validateAddress(p.address, false)
      if (!adRes.ok) errs.address = adRes.error || 'Enter a valid address.'
    }
    if (p.pinCode) {
      const pinRes = validatePinCode(p.pinCode, false)
      if (!pinRes.ok) errs.pinCode = pinRes.error || 'Enter a valid 6-digit PIN code.'
    }
    if (p.emergencyContactName) {
      const ecName = validatePersonName(p.emergencyContactName, { label: 'Emergency contact name', required: false })
      if (!ecName.ok) errs.emergencyContactName = ecName.error || 'Enter a valid emergency contact name.'
    }
    if (p.emergencyContactPhone) {
      const ecPhone = validatePhoneNumber(p.emergencyContactPhone, { required: false, label: 'Emergency contact number' })
      if (!ecPhone.ok) errs.emergencyContactPhone = ecPhone.error || 'Enter a valid emergency contact phone.'
    }

    const metricKinds: HealthMetricKind[] = [
      'height',
      'weight',
      'bloodPressure',
      'bloodSugar',
      'heartRate',
      'pulseRate',
      'bodyTemperature',
      'oxygenSaturation',
    ]
    const warns: string[] = []
    for (const k of metricKinds) {
      const rawVal = String(p[k] || '').trim()
      if (!rawVal || rawVal === 'unknown' || rawVal === 'later') continue
      const mRes = validateHealthMetric(k, rawVal)
      if (!mRes.ok) errs[k] = mRes.error || `Invalid ${k} reading.`
      else if (mRes.warning) warns.push(mRes.warning)
    }

    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) {
      toast.error(Object.values(errs)[0])
      return
    }

    if (warns.length > 0 && pendingExtremeConfirm.length === 0) {
      setPendingExtremeConfirm(warns)
      toast.warning(warns[0], { description: 'Tap Save again to confirm this medical value is exact.' })
      return
    }

    setSaving(true)
    const ok = await updateProfile(p)
    setSaving(false)
    if (ok) {
      setDraft(null)
      setPendingExtremeConfirm([])
      toast.success('Profile updated')
    }
  }

  async function submitReading(e: React.FormEvent) {
    e.preventDefault()
    const cleanVal = readingForm.value.trim()
    if (!cleanVal) return toast.error('Enter a reading value.')
    const metricMap: Partial<Record<typeof readingForm.type, HealthMetricKind>> = {
      blood_pressure: 'bloodPressure',
      blood_glucose: 'bloodSugar',
      weight: 'weight',
      height: 'height',
    }
    const kind = metricMap[readingForm.type]
    if (kind) {
      const check = validateHealthMetric(kind, cleanVal)
      if (!check.ok) return toast.error(check.error || 'Invalid measurement value.')
      if (check.warning) toast.warning(check.warning)
    }
    if (new Date(readingForm.measuredAt).getTime() > Date.now() + 86400000) {
      return toast.error('Measurement date cannot be in the future.')
    }
    const ok = await addHealthReading({
      ...readingForm,
      value: cleanVal,
      measuredAt: new Date(readingForm.measuredAt).toISOString(),
    })
    if (ok) {
      toast.success('Health reading saved with date & source')
      setReadingForm((f) => ({ ...f, value: '', notes: '' }))
      setReadingOpen(false)
    }
  }

  async function saveWhatsApp(e: React.FormEvent) {
    e.preventDefault()
    setWaSaving(true)
    try {
      const res = await apiFetch<{
        preferences: { optIn: boolean; phone: string; notifyAppointments: boolean; notifyMedicines: boolean }
      }>('/api/whatsapp/opt-in', {
        method: 'POST',
        json: {
          optIn: waOptIn,
          phone: waPhone,
          notifyAppointments: waAppt,
          notifyMedicines: waMeds,
        },
      })
      setWaOptIn(res.preferences.optIn)
      setWaPhone(res.preferences.phone)
      await refreshMe()
      toast.success(res.preferences.optIn ? 'WhatsApp notifications enabled' : 'WhatsApp preferences saved')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to save WhatsApp settings')
    } finally {
      setWaSaving(false)
    }
  }

  async function sendTestWhatsApp() {
    setWaTesting(true)
    try {
      const res = await apiFetch<{ sent: boolean; metaMessageId?: string }>('/api/whatsapp/test', {
        method: 'POST',
        json: { mode: 'template' },
      })
      toast.success('WhatsApp message accepted by Meta API', {
        description: res.metaMessageId ? `Message ID: ${res.metaMessageId}` : undefined,
      })
      const status = await apiFetch<{ logs: WhatsAppLogItem[] }>('/api/whatsapp/status')
      setWaLogs(status.logs || [])
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'WhatsApp send failed')
      apiFetch<{ logs: WhatsAppLogItem[] }>('/api/whatsapp/status')
        .then((s) => setWaLogs(s.logs || []))
        .catch(() => {})
    } finally {
      setWaTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.profile')}
        title={t('profile.title')}
        description={tr('All medical details are optional. Unknown values are never assumed normal, and you stay in full control of your records.')}
      />

      <Tabs
        tabs={[
          { id: 'profile', label: t('prof.tabDetails') },
          { id: 'readings', label: t('prof.tabReadings') },
          { id: 'privacy', label: t('prof.tabPrivacy') },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'profile' && (
        <form onSubmit={saveProfile} className="flex flex-col gap-6">
          <Card className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl text-primary">{tr('Basic details')}</h2>
              <LanguageSwitcher />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('auth.fullName')} htmlFor="p-name" error={fieldErrors.fullName}>
                <input id="p-name" value={p.fullName} onChange={(e) => set('fullName')(e.target.value)} aria-invalid={!!fieldErrors.fullName} className={inputClass} />
              </Field>
              <Field label={tr('Email Address')} htmlFor="p-email" error={fieldErrors.email}>
                <input
                  id="p-email"
                  type="email"
                  value={draft?.email !== undefined ? draft.email : account?.email || p.email || ''}
                  readOnly={isEmailVerified}
                  onChange={(e) => {
                    if (isEmailVerified) return
                    set('email')(e.target.value)
                    setVerifySent(false)
                    setVerifyCode('')
                    setDevVerifyCode(null)
                    setVerifyErr('')
                  }}
                  placeholder="name@example.com"
                  aria-invalid={!!fieldErrors.email}
                  className={cn(inputClass, isEmailVerified && 'bg-muted/50 text-muted-foreground')}
                />
                {!isEmailVerified && (
                  <div className="mt-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <MailCheck className="size-4 text-amber-600" />
                        <span>{tr('Verify your email so you can log in with email anytime.')}</span>
                      </div>
                      <Btn
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={verifySending}
                        onClick={sendProfileEmailCode}
                      >
                        {verifySending && <Loader2 className="animate-spin" />}
                        {verifySent ? tr('Resend Code') : tr('Verify Email')}
                      </Btn>
                    </div>
                    {(verifyOpen || verifySent) && (
                      <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-2.5">
                        {devVerifyCode && (
                          <p className="text-xs text-primary">
                            {tr('Verification code:')}{' '}
                            <strong className="font-mono tracking-wider">{devVerifyCode}</strong>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={verifyCode}
                            onChange={(e) => {
                              setVerifyErr('')
                              setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                            }}
                            placeholder={tr('Enter 6-digit code')}
                            className={`${inputClass} h-9 flex-1 font-mono tracking-widest`}
                          />
                          <Btn
                            type="button"
                            size="sm"
                            disabled={verifyConfirming || verifyCode.length !== 6}
                            onClick={confirmProfileEmailCode}
                          >
                            {verifyConfirming && <Loader2 className="animate-spin" />}
                            {tr('Confirm Email')}
                          </Btn>
                        </div>
                      </div>
                    )}
                    {verifyErr && (
                      <p role="alert" className="mt-2 text-xs text-destructive">
                        {verifyErr}
                      </p>
                    )}
                  </div>
                )}
              </Field>
              <Field label={tr('Mobile / Phone Number')} htmlFor="p-phone" error={fieldErrors.phone} hint={tr('Used in Doctor Appointments & Emergency SOS')}>
                <input id="p-phone" type="tel" value={p.phone || ''} onChange={(e) => set('phone')(e.target.value)} placeholder="+91 98765 43210" aria-invalid={!!fieldErrors.phone} className={inputClass} />
              </Field>
              <Field label={tr('Date of Birth')} htmlFor="p-dob" error={fieldErrors.dob}>
                <input id="p-dob" type="date" max={new Date().toISOString().slice(0, 10)} value={p.dob || ''} onChange={(e) => set('dob')(e.target.value)} aria-invalid={!!fieldErrors.dob} className={inputClass} />
              </Field>
              <Field label={tr('Age')} htmlFor="p-age" error={fieldErrors.age}>
                <input id="p-age" inputMode="numeric" value={p.age} onChange={(e) => set('age')(e.target.value)} aria-invalid={!!fieldErrors.age} className={inputClass} />
              </Field>
              <Field label={tr('Gender')} htmlFor="p-gender" optional={t('onb.optional')}>
                <select id="p-gender" value={p.gender || ''} onChange={(e) => set('gender')(e.target.value)} className={inputClass}>
                  <option value="">{tr('Select…')}</option>
                  {['Prefer not to say', 'Female', 'Male', 'Non-binary', 'Other'].map((g) => (
                    <option key={g} value={g}>{tr(g)}</option>
                  ))}
                </select>
              </Field>
              <Field label={tr('Address')} htmlFor="p-addr" error={fieldErrors.address}>
                <input id="p-addr" value={p.address || ''} onChange={(e) => set('address')(e.target.value)} placeholder={tr('Street, locality')} aria-invalid={!!fieldErrors.address} className={inputClass} />
              </Field>
              <Field label={tr('PIN Code')} htmlFor="p-pin" error={fieldErrors.pinCode}>
                <input id="p-pin" inputMode="numeric" maxLength={6} value={p.pinCode || ''} onChange={(e) => set('pinCode')(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="411001" aria-invalid={!!fieldErrors.pinCode} className={inputClass} />
              </Field>
              <div className="sm:col-span-2">
                <Field label={tr('Location')} htmlFor="p-loc">
                  <input id="p-loc" value={p.location} onChange={(e) => set('location')(e.target.value)} className={inputClass} />
                </Field>
              </div>
            </div>
            <div className="mt-2 border-t border-border pt-4">
              <h3 className="mb-3 text-sm font-semibold text-primary">{tr('Emergency contact')}</h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={tr('Contact name')} htmlFor="ec-name" error={fieldErrors.emergencyContactName} optional={t('onb.optional')}>
                  <input id="ec-name" value={p.emergencyContactName || ''} onChange={(e) => set('emergencyContactName')(e.target.value)} aria-invalid={!!fieldErrors.emergencyContactName} className={inputClass} placeholder="e.g. Priya Sharma" />
                </Field>
                <Field label={tr('Phone number')} htmlFor="ec-phone" error={fieldErrors.emergencyContactPhone} optional={t('onb.optional')}>
                  <input id="ec-phone" value={p.emergencyContactPhone || ''} onChange={(e) => set('emergencyContactPhone')(e.target.value)} aria-invalid={!!fieldErrors.emergencyContactPhone} className={inputClass} placeholder="+91 98XXXXXXXX" />
                </Field>
                <Field label={tr('Relationship')} htmlFor="ec-rel" optional={t('onb.optional')}>
                  <input id="ec-rel" value={p.emergencyContactRelation || ''} onChange={(e) => set('emergencyContactRelation')(e.target.value)} className={inputClass} placeholder={tr('e.g. Spouse, Parent')} />
                </Field>
              </div>
            </div>
          </Card>

          <CollapsibleCard
            title={tr('Health information (optional)')}
            subtitle={tr('Height, weight, BP, glucose, heart rate, allergies & conditions')}
            mobileCollapsed
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <MedicalInput id="p-height" label={tr('Height')} unit="cm" value={p.height} onChange={set('height')} />
              <MedicalInput id="p-weight" label={tr('Weight')} unit="kg" value={p.weight} onChange={set('weight')} />
              <MedicalInput id="p-bg" label={tr('Blood group')} value={p.bloodGroup} onChange={set('bloodGroup')} options={['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']} />
              <MedicalInput id="p-bp" label={tr('Blood pressure')} unit="mmHg" value={p.bloodPressure} onChange={set('bloodPressure')} />
              <MedicalInput id="p-sugar" label={tr('Blood glucose')} unit="mg/dL" value={p.bloodSugar} onChange={set('bloodSugar')} />
              <MedicalInput id="p-hr" label={tr('Resting heart rate')} unit="bpm" value={p.heartRate || ''} onChange={set('heartRate')} />
              <MedicalInput id="p-pulse" label={tr('Pulse rate')} unit="bpm" value={p.pulseRate || ''} onChange={set('pulseRate')} />
              <MedicalInput id="p-spo2" label={tr('Oxygen saturation (SpO2)')} unit="%" value={p.oxygenSaturation || ''} onChange={set('oxygenSaturation')} />
              <MedicalInput id="p-temp" label={tr('Body temperature')} unit="°F" value={p.bodyTemperature || ''} onChange={set('bodyTemperature')} />
              <MedicalInput id="p-allergies" label={tr('Allergies')} value={p.allergies} onChange={set('allergies')} />
              <MedicalInput id="p-cond" label={tr('Existing conditions')} value={p.conditions} onChange={set('conditions')} />
              <MedicalInput id="p-meds" label={tr('Current medications')} value={p.medications} onChange={set('medications')} />
              <div className="sm:col-span-2">
                <MedicalInput id="p-surg" label={tr('Previous surgeries')} value={p.previousSurgeries || ''} onChange={set('previousSurgeries')} />
              </div>
            </div>
          </CollapsibleCard>

          <CollapsibleCard
            title={tr('Wellness goals')}
            badge={<span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-primary">{(p.goals || []).length}</span>}
            mobileCollapsed
          >
            <div className="flex flex-wrap gap-2">
              {GOALS.map((g) => {
                const on = (p.goals || []).includes(g)
                return (
                  <Chip
                    key={g}
                    active={on}
                    onClick={() => set('goals')(on ? p.goals.filter((x) => x !== g) : [...(p.goals || []), g])}
                  >
                    {tr(g)}
                  </Chip>
                )
              })}
            </div>
          </CollapsibleCard>

          {pendingExtremeConfirm.length > 0 && (
            <div role="alert" className="rounded-2xl border border-amber-400/50 bg-amber-50 p-4 text-xs text-amber-900">
              <p className="font-semibold">{tr('Please double-check flagged medical values before saving:')}</p>
              <ul className="mt-1 list-disc pl-4">
                {pendingExtremeConfirm.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              <p className="mt-1.5 font-medium">{tr('Tap Save again to confirm these values are exact.')}</p>
            </div>
          )}

          <div className="flex justify-end">
            <Btn type="submit" size="lg" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />} {pendingExtremeConfirm.length > 0 ? tr('Confirm & Save') : t('common.save')}
            </Btn>
          </div>
        </form>
      )}

      {tab === 'profile' && (
        <CollapsibleCard
          title={tr('Medical Reports & History')}
          subtitle={`${(data.prescriptions || []).length} ${tr('documents')} · ${(data.healthReadings || []).length} ${tr('readings')}`}
          mobileCollapsed
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground sm:text-sm">
              {tr('Upload lab reports, discharge summaries, or prescriptions so your health history stays in one place.')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Btn type="button" size="sm" variant="secondary" disabled={summaryBusy} onClick={generateSummary}>
                {summaryBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                {tr('Doctor-Ready Summary')}
              </Btn>
              <Btn
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void downloadApiFile('/api/profile/export-pdf', 'healix-overall-health-report.pdf').catch((err) =>
                    toast.error(err instanceof ApiError ? err.message : tr('Could not download PDF report.')),
                  )
                }}
              >
                <Download className="size-3.5" /> {tr('Download Report (PDF)')}
              </Btn>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90">
                {reportUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                <span>{reportUploading ? tr('Uploading...') : tr('Upload report')}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  className="hidden"
                  disabled={reportUploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    setReportUploading(true)
                    try {
                      await uploadDocument(file, 'prescription')
                      toast.success(tr('Report uploaded to your profile'))
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : tr('Upload failed'))
                    } finally {
                      setReportUploading(false)
                      e.target.value = ''
                    }
                  }}
                />
              </label>
            </div>
          </div>

          <div className="grid gap-3 rounded-2xl bg-secondary/40 p-4 text-xs sm:grid-cols-3">
            <div>
              <p className="font-semibold uppercase tracking-wider text-muted-foreground">{tr('Conditions')}</p>
              <p className="mt-1 text-foreground">
                {data.profile.conditions || tr('None recorded')}
              </p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wider text-muted-foreground">{tr('Allergies')}</p>
              <p className="mt-1 text-foreground">
                {data.profile.allergies || tr('None recorded')}
              </p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wider text-muted-foreground">{tr('Vitals & readings')}</p>
              <p className="mt-1 text-foreground">
                {(data.healthReadings || []).length} {tr('recorded measurements')}
              </p>
            </div>
          </div>

          {(data.prescriptions || []).length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {tr('No medical reports or prescriptions uploaded yet.')}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {(data.prescriptions || []).map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                      <FileText className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{doc.name}</p>
                      <p className="text-xs text-muted-foreground">{doc.date}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/medicines/prescriptions/${doc.id}/download`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      <Download className="size-3.5" /> {tr('View')}
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await deletePrescription(doc.id)
                        toast(tr('Report removed'))
                      }}
                      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                      aria-label="Delete report"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CollapsibleCard>
      )}

      {tab === 'readings' && (
        <Card className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-2xl text-primary">Recorded measurements</h2>
              <p className="text-sm text-muted-foreground">Every reading keeps its measurement date and source.</p>
            </div>
            <Btn size="sm" onClick={() => setReadingOpen(true)}>
              <Plus /> Add reading
            </Btn>
          </div>
          {(data.healthReadings || []).length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">No readings recorded yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {data.healthReadings.map((r) => {
                const st = readingStatus(r.type, r.value)
                return (
                <li key={r.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                      <span>{r.type.replace('_', ' ')}: <span className="text-primary">{r.value} {r.unit}</span></span>
                      {st !== 'normal' && (
                        <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-destructive">
                          {tr(st === 'elevated' ? 'Elevated' : 'Low')}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(r.measuredAt).toLocaleDateString('en-IN')} · Source: {r.source}
                      {r.notes ? ` · ${r.notes}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteHealthReading(r.id)
                      toast('Reading removed')
                    }}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                    aria-label="Delete reading"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
                )
              })}
            </ul>
          )}
        </Card>
      )}

      <Modal open={summaryOpen} onClose={() => setSummaryOpen(false)} title={tr('Doctor-Ready Health Summary')} wide>
        <div className="flex flex-col gap-4">
          <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-secondary/40 p-4 font-sans text-sm leading-relaxed text-foreground">
            {summaryText}
          </pre>
          <div className="flex flex-wrap justify-end gap-2">
            <Btn
              type="button"
              variant="outline"
              onClick={async () => {
                try {
                  const token = getStoredToken()
                  const headers = new Headers({ 'Content-Type': 'application/json' })
                  if (token) headers.set('Authorization', `Bearer ${token}`)
                  const res = await fetch(resolveApiUrl('/api/profile/summary-pdf'), {
                    method: 'POST',
                    credentials: 'include',
                    headers,
                    body: JSON.stringify({ title: 'Doctor-Ready Health Summary', summary: summaryText }),
                  })
                  if (!res.ok) throw new Error(`PDF export failed (${res.status})`)
                  const blob = await res.blob()
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = 'healix-doctor-summary.pdf'
                  document.body.appendChild(a)
                  a.click()
                  a.remove()
                  setTimeout(() => URL.revokeObjectURL(url), 1000)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : tr('Could not download summary PDF.'))
                }
              }}
            >
              <Download className="size-3.5" /> {tr('Download PDF')}
            </Btn>
            <Btn
              type="button"
              variant="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(summaryText)
                toast.success(tr('Health summary copied'))
              }}
            >
              <Copy className="size-3.5" /> {tr('Copy summary')}
            </Btn>
            <Btn type="button" onClick={() => setSummaryOpen(false)}>
              {t('common.close')}
            </Btn>
          </div>
        </div>
      </Modal>

      {tab === 'privacy' && (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-primary">
                <MessageCircle className="size-5" />
                <h2 className="font-serif text-2xl">WhatsApp notifications</h2>
              </div>
              <p className="text-sm text-muted-foreground">
                Opt in to receive appointment updates and medicine reminders via WhatsApp Cloud API.
                {waConfigured === false && ' (Server WhatsApp credentials are not configured.)'}
              </p>
              <form onSubmit={saveWhatsApp} className="flex flex-col gap-3">
                <Field label="WhatsApp mobile number" htmlFor="wa-phone" hint="Include country code, e.g. +919876543210">
                  <input
                    id="wa-phone"
                    value={waPhone}
                    onChange={(e) => setWaPhone(e.target.value)}
                    placeholder="+919876543210"
                    className={inputClass}
                  />
                </Field>
                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={waOptIn}
                    onChange={(e) => setWaOptIn(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span>I opt in to receive Healix health notifications on WhatsApp.</span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={waAppt}
                    onChange={(e) => setWaAppt(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span>Send appointment request confirmations & updates</span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={waMeds}
                    onChange={(e) => setWaMeds(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span>Send scheduled medicine reminders</span>
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Btn type="submit" size="sm" disabled={waSaving}>
                    {waSaving ? 'Saving…' : 'Save WhatsApp preferences'}
                  </Btn>
                  {waOptIn && waPhone && (
                    <Btn type="button" size="sm" variant="secondary" disabled={waTesting} onClick={sendTestWhatsApp}>
                      <Send /> {waTesting ? 'Sending…' : 'Send test message'}
                    </Btn>
                  )}
                </div>
              </form>
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-primary">
                <ShieldCheck className="size-5" />
                <h2 className="font-serif text-2xl">Consent & AI context</h2>
              </div>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(p.consent?.healthDataGranted)}
                  onChange={(e) =>
                    updateProfile({
                      consent: {
                        healthDataGranted: e.target.checked,
                        aiContextGranted: p.consent?.aiContextGranted ?? true,
                        version: '1.0',
                      },
                    })
                  }
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                />
                <span>Allow Healix to store my optional medical history in my private account.</span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 text-sm">
                <input
                  type="checkbox"
                  checked={p.consent?.aiContextGranted ?? true}
                  onChange={(e) =>
                    updateProfile({
                      consent: {
                        healthDataGranted: p.consent?.healthDataGranted ?? false,
                        aiContextGranted: e.target.checked,
                        version: '1.0',
                      },
                    })
                  }
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                />
                <span>Share my profile summary with the Gemini AI Assistant for personalised responses.</span>
              </label>

              <div className="mt-auto flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{tr('Download Overall Patient Health Report')}</p>
                    <p className="text-xs text-muted-foreground">{tr('Download a formatted PDF report of your profile, vitals, medicines, symptoms, diet & wellness logs.')}</p>
                  </div>
                  <Btn
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void downloadApiFile('/api/profile/export-pdf', 'healix-overall-health-report.pdf').catch((err) =>
                        toast.error(err instanceof ApiError ? err.message : tr('PDF export failed.')),
                      )
                    }}
                  >
                    <Download className="size-3.5" /> {tr('Download PDF Report')}
                  </Btn>
                </div>
              </div>

              <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
                <p className="text-sm font-medium text-destructive">Clear sensitive health records or delete account</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Remove stored medical history or permanently delete your account and all records.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn
                    size="sm"
                    variant="outline"
                    className={cn('border-destructive/40 text-destructive hover:bg-destructive/10')}
                    onClick={async () => {
                      const ok = await deleteHealthData()
                      if (ok) {
                        setDraft(null)
                        toast.success('Sensitive health details cleared')
                      }
                    }}
                  >
                    <Trash2 /> Clear health details
                  </Btn>
                  <Btn
                    size="sm"
                    variant="outline"
                    className="border-destructive/40 text-destructive hover:bg-destructive/10"
                    onClick={() => setDelOpen(true)}
                  >
                    Delete account
                  </Btn>
                </div>
              </div>
            </Card>
          </div>

          <Card className="flex flex-col gap-4">
            <div className="flex items-center gap-2 text-primary">
              <KeyRound className="size-5" />
              <h3 className="font-serif text-xl">Change password</h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                if (pwForm.newPassword.length < 8) return toast.error('New password must be at least 8 characters.')
                if (pwForm.newPassword !== pwForm.confirmPassword) return toast.error('New passwords do not match.')
                setPwBusy(true)
                try {
                  await apiFetch('/api/auth/change-password', {
                    method: 'POST',
                    json: { currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword },
                  })
                  toast.success('Password updated successfully')
                  setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
                } catch (err) {
                  toast.error(err instanceof ApiError ? err.message : 'Failed to change password')
                } finally {
                  setPwBusy(false)
                }
              }}
              className="grid gap-3 sm:grid-cols-3"
            >
              <Field label="Current password" htmlFor="cur-pw">
                <input id="cur-pw" type="password" value={pwForm.currentPassword} onChange={(e) => setPwForm((f) => ({ ...f, currentPassword: e.target.value }))} className={inputClass} required />
              </Field>
              <Field label="New password" htmlFor="new-pw">
                <input id="new-pw" type="password" value={pwForm.newPassword} onChange={(e) => setPwForm((f) => ({ ...f, newPassword: e.target.value }))} className={inputClass} required />
              </Field>
              <Field label="Confirm new password" htmlFor="conf-pw">
                <input id="conf-pw" type="password" value={pwForm.confirmPassword} onChange={(e) => setPwForm((f) => ({ ...f, confirmPassword: e.target.value }))} className={inputClass} required />
              </Field>
              <div className="sm:col-span-3">
                <Btn type="submit" size="sm" disabled={pwBusy}>
                  {pwBusy ? 'Updating…' : 'Update password'}
                </Btn>
              </div>
            </form>
          </Card>

          {waLogs.length > 0 && (
            <Card className="flex flex-col gap-3">
              <h3 className="font-serif text-xl text-primary">Recent WhatsApp delivery log</h3>
              <ul className="flex flex-col divide-y divide-border text-sm">
                {waLogs.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{l.messagePreview}</p>
                      <p className="text-xs text-muted-foreground">
                        {l.category} · {new Date(l.createdAt).toLocaleString('en-IN')}
                        {l.errorMessage ? ` · ${l.errorMessage}` : ''}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
                        l.status === 'failed'
                          ? 'bg-destructive/10 text-destructive'
                          : l.status === 'read' || l.status === 'delivered'
                            ? 'bg-secondary text-primary'
                            : 'bg-muted text-foreground',
                      )}
                    >
                      {l.status}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <Modal open={readingOpen} onClose={() => setReadingOpen(false)} title="Add a health reading" description="Record the value along with measurement date and source.">
        <form onSubmit={submitReading} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type" htmlFor="r-type">
              <select
                id="r-type"
                value={readingForm.type}
                onChange={(e) => {
                  const type = e.target.value as HealthReading['type']
                  const units: Record<HealthReading['type'], string> = {
                    blood_pressure: 'mmHg',
                    blood_glucose: 'mg/dL',
                    weight: 'kg',
                    height: 'cm',
                    other: '',
                  }
                  setReadingForm((f) => ({ ...f, type, unit: units[type] }))
                }}
                className={inputClass}
              >
                <option value="blood_pressure">Blood pressure</option>
                <option value="blood_glucose">Blood glucose</option>
                <option value="weight">Weight</option>
                <option value="height">Height</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Source" htmlFor="r-src">
              <select
                id="r-src"
                value={readingForm.source}
                onChange={(e) => setReadingForm((f) => ({ ...f, source: e.target.value as HealthReading['source'] }))}
                className={inputClass}
              >
                <option value="self-reported">Self-reported</option>
                <option value="lab-report">Lab report</option>
                <option value="clinic">Clinic</option>
                <option value="device">Home device</option>
              </select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Value" htmlFor="r-val">
              <input id="r-val" value={readingForm.value} onChange={(e) => setReadingForm((f) => ({ ...f, value: e.target.value }))} placeholder="e.g. 118/78 or 96" className={inputClass} required />
            </Field>
            <Field label="Date measured" htmlFor="r-date">
              <input id="r-date" type="date" value={readingForm.measuredAt} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setReadingForm((f) => ({ ...f, measuredAt: e.target.value }))} className={inputClass} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="r-notes" optional="Optional">
            <input id="r-notes" value={readingForm.notes} onChange={(e) => setReadingForm((f) => ({ ...f, notes: e.target.value }))} placeholder="e.g. Fasting morning check" className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setReadingOpen(false)}>
              {t('common.cancel')}
            </Btn>
            <Btn type="submit">{t('common.save')}</Btn>
          </div>
        </form>
      </Modal>
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Delete your Healix account" description="This permanently removes your account, health records, and uploaded files.">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setDelBusy(true)
            try {
              await apiFetch('/api/auth/account', { method: 'DELETE', json: { password: delPassword } })
              toast.success('Account deleted')
              await logout()
              router.replace('/')
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : 'Could not delete account')
              setDelBusy(false)
            }
          }}
          className="flex flex-col gap-4"
        >
          <Field label="Confirm your password" htmlFor="del-pw">
            <input id="del-pw" type="password" value={delPassword} onChange={(e) => setDelPassword(e.target.value)} className={inputClass} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setDelOpen(false)}>{t('common.cancel')}</Btn>
            <Btn type="submit" disabled={delBusy} className="bg-destructive text-white hover:bg-destructive/90">
              {delBusy ? 'Deleting…' : 'Permanently delete'}
            </Btn>
          </div>
        </form>
      </Modal>
    </div>
  )
}
