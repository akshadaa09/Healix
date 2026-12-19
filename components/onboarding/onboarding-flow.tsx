'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Logo } from '@/components/healix/logo'
import { PictogramBadge } from '@/components/healix/pictograms'
import { Btn, Chip, Field, inputClass } from '@/components/healix/ui'
import { EMPTY_PROFILE, displayValue, type Profile } from '@/lib/health'
import { LANGUAGES } from '@/lib/i18n'
import type { PictogramName } from '@/lib/demo-data'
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

export const GOALS = [
  'Better sleep',
  'Healthy eating',
  'Weight management',
  'Improve fitness',
  'Manage medicines',
  'Reduce stress',
  'Improve daily wellness',
]

const SELECTS = {
  food: ['Vegetarian', 'Eggetarian', 'Non-vegetarian', 'Vegan', 'Jain'],
  activityLevel: ['Mostly sitting', 'Lightly active', 'Moderately active', 'Very active'],
  waterIntake: ['1–3 glasses', '4–6 glasses', '7–9 glasses', '10+ glasses'],
  sleepRoutine: ['Before 10 PM – 6 AM', '10–11 PM – 6:30 AM', '11 PM – 7 AM', 'After midnight', 'It varies a lot'],
  bloodGroup: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
  gender: ['Prefer not to say', 'Female', 'Male', 'Non-binary', 'Other'],
}

export function MedicalInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  unit,
  options,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  unit?: string
  options?: string[]
}) {
  const { t } = useApp()
  const flagged = value === 'unknown' || value === 'later'
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {options ? (
        <select id={id} value={flagged ? '' : value} disabled={flagged} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, 'disabled:opacity-50')}>
          <option value="">Select…</option>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <div className="relative">
          <input
            id={id}
            value={flagged ? '' : value}
            disabled={flagged}
            onChange={(e) => onChange(e.target.value)}
            placeholder={flagged ? displayValue(value, { unknown: t('onb.dontKnow'), later: t('onb.addLater'), empty: '' }) : placeholder}
            className={cn(inputClass, unit && 'pr-14', 'disabled:opacity-50')}
          />
          {unit && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{unit}</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(['unknown', 'later'] as const).map((flag) => (
          <button
            key={flag}
            type="button"
            aria-pressed={value === flag}
            onClick={() => onChange(value === flag ? '' : flag)}
            className={cn(
              'cursor-pointer rounded-full border px-3 py-1 text-xs transition',
              value === flag ? 'border-accent bg-accent text-accent-foreground' : 'border-border text-muted-foreground hover:border-accent',
            )}
          >
            {flag === 'unknown' ? t('onb.dontKnow') : t('onb.addLater')}
          </button>
        ))}
      </div>
    </div>
  )
}

function SelectRow({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-sm font-medium text-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Chip key={o} active={value === o} onClick={() => onChange(value === o ? '' : o)}>
            {o}
          </Chip>
        ))}
      </div>
    </fieldset>
  )
}

const STEP_ICONS: PictogramName[] = ['assistant', 'heart', 'activity', 'nutrition', 'scheme']

export function OnboardingFlow() {
  const { t, data, account, completeOnboarding, hydrated, session } = useApp()
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [p, setP] = useState<Profile>(EMPTY_PROFILE)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [initialised, setInitialised] = useState(false)

  useEffect(() => {
    if (!hydrated) return
    if (!session) router.replace('/login')
    else if (data && !initialised) {
      setP({
        ...EMPTY_PROFILE,
        ...data.profile,
        email: data.profile.email || account?.email || '',
        phone: data.profile.phone || account?.phoneNumber || '',
        consent: data.profile.consent ?? { healthDataGranted: false, aiContextGranted: true, version: '1.0' },
      })
      setInitialised(true)
    }
  }, [hydrated, session, data, account, initialised, router])

  const set = <K extends keyof Profile>(k: K) => (v: Profile[K]) => {
    setErrors((prev) => {
      if (!prev[String(k)]) return prev
      const nextErr = { ...prev }
      delete nextErr[String(k)]
      return nextErr
    })
    setP((s) => ({ ...s, [k]: v }))
  }
  const steps = [t('onb.basic'), t('onb.medical'), t('onb.lifestyle'), t('onb.goals'), t('onb.review')]

  const hasSensitiveMedical = [
    p.bloodGroup,
    p.bloodPressure,
    p.bloodSugar,
    p.allergies,
    p.conditions,
    p.medications,
    p.previousSurgeries,
  ].some((v) => v && v !== 'unknown' && v !== 'later')

  function validate() {
    const e: Record<string, string> = {}
    if (step === 0) {
      const nameCheck = validatePersonName(p.fullName, { label: 'Full name', required: true })
      if (!nameCheck.ok) e.fullName = nameCheck.error || 'Please enter a valid name.'

      const emailCheck = validateEmail(p.email || '', { required: true })
      if (!emailCheck.ok) e.email = emailCheck.error || 'Enter a valid email address.'

      const ph = validatePhoneNumber(p.phone || '', { required: true, label: 'Mobile number' })
      if (!ph.ok) e.phone = ph.error || 'Enter a valid mobile number.'

      if (!String(p.dob || '').trim()) {
        e.dob = 'Date of birth is required.'
      }
      if (!String(p.age || '').trim()) {
        e.age = 'Age is required.'
      }
      const dobAgeCheck = validateDobAndAge(p.dob, p.age)
      if (!dobAgeCheck.ok) {
        if (dobAgeCheck.dobError) e.dob = dobAgeCheck.dobError
        if (dobAgeCheck.ageError) e.age = dobAgeCheck.ageError
      }

      if (p.address) {
        const ad = validateAddress(p.address, false)
        if (!ad.ok) e.address = ad.error || 'Enter a valid address.'
      }
      if (p.pinCode) {
        const pc = validatePinCode(p.pinCode, false)
        if (!pc.ok) e.pinCode = pc.error || 'Enter a valid 6-digit PIN code.'
      }
    }
    if (step === 1) {
      const checks: Array<[HealthMetricKind, string]> = [
        ['height', p.height],
        ['weight', p.weight],
        ['bloodPressure', p.bloodPressure],
        ['bloodSugar', p.bloodSugar],
      ]
      const warns: string[] = []
      for (const [k, v] of checks) {
        if (!v || ['unknown', 'later'].includes(v)) continue
        const res = validateHealthMetric(k, v)
        if (!res.ok) e[k] = res.error || 'Invalid measurement.'
        else if (res.warning) warns.push(res.warning)
      }
      if (Object.keys(e).length === 0 && warns.length > 0) {
        toast.warning(warns[0], { description: 'Verify your entry is accurate before continuing.' })
      }
    }
    if (step === 4) {
      if (hasSensitiveMedical && !p.consent?.healthDataGranted) {
        e.consent = t('onb.consentRequired')
      }
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function next() {
    if (!validate()) return
    setStep((s) => Math.min(s + 1, steps.length - 1))
  }

  async function finish() {
    if (!validate()) return
    setSaving(true)
    const ok = await completeOnboarding(p)
    setSaving(false)
    if (ok) {
      toast.success('Profile complete · +50 wellness points', { description: 'Welcome to Healix. Your dashboard is ready.' })
      router.replace('/dashboard')
    }
  }

  function onDobChange(v: string) {
    const age = v ? Math.floor((Date.now() - new Date(v).getTime()) / 31557600000) : ''
    setP((s) => ({ ...s, dob: v, age: age && age > 0 ? String(age) : s.age }))
  }

  const reviewRows: [string, string, number][] = [
    ['Name', p.fullName, 0],
    ['Age', p.age, 0],
    ['Gender', p.gender, 0],
    ['Location', p.location, 0],
    ['Preferred language', p.language, 0],
    ['Height', p.height && !['unknown', 'later'].includes(p.height) ? `${p.height} cm` : p.height, 1],
    ['Weight', p.weight && !['unknown', 'later'].includes(p.weight) ? `${p.weight} kg` : p.weight, 1],
    ['Blood group', p.bloodGroup, 1],
    ['Blood pressure', p.bloodPressure, 1],
    ['Blood sugar', p.bloodSugar, 1],
    ['Allergies', p.allergies, 1],
    ['Conditions', p.conditions, 1],
    ['Current medicines', p.medications, 1],
    ['Previous surgeries', p.previousSurgeries, 1],
    ['Food preference', p.food, 2],
    ['Dietary restrictions', p.dietaryRestrictions, 2],
    ['Sleep routine', p.sleepRoutine, 2],
    ['Activity level', p.activityLevel, 2],
    ['Water intake', p.waterIntake, 2],
    ['Goals', p.goals.join(', '), 3],
  ]

  return (
    <div className="min-h-dvh">
      <header className="safe-area-pt mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-4 sm:px-5 sm:py-6 md:px-8">
        <Logo href="/" />
        <LanguageSwitcher compact />
      </header>

      <main className="mx-auto grid max-w-5xl gap-8 px-4 pb-16 sm:px-5 sm:pb-20 md:gap-10 md:px-8 lg:grid-cols-[240px_1fr]">
        <aside className="flex flex-col gap-6">
          <div className="flex items-center gap-3 lg:flex-col lg:items-start">
            <PictogramBadge name={STEP_ICONS[step]} size="lg" animate key={step} />
            <div>
              <p className="text-sm text-muted-foreground">
                {t('onb.step')} {step + 1} {t('onb.of')} {steps.length}
              </p>
              <p className="font-serif text-2xl text-primary">{steps[step]}</p>
            </div>
          </div>
          <ol className="hidden flex-col gap-1 lg:flex">
            {steps.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  disabled={i > step}
                  onClick={() => setStep(i)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition disabled:cursor-default',
                    i === step ? 'bg-secondary font-medium text-primary' : i < step ? 'text-foreground hover:bg-muted' : 'text-muted-foreground',
                  )}
                  aria-current={i === step ? 'step' : undefined}
                >
                  <span className={cn('flex size-6 items-center justify-center rounded-full text-xs', i < step ? 'bg-primary text-primary-foreground' : 'border border-border')}>
                    {i < step ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  {s}
                </button>
              </li>
            ))}
          </ol>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary lg:hidden">
            <motion.div className="h-full bg-primary" animate={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
        </aside>

        <section className="flex flex-col gap-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col gap-6"
            >
              {step === 0 && (
                <>
                  <StepIntro title={t('onb.intro0Title')} body={t('onb.intro0Body')} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Field label={`${t('auth.fullName')} *`} htmlFor="fullName" error={errors.fullName}>
                        <input id="fullName" value={p.fullName} onChange={(e) => set('fullName')(e.target.value)} className={inputClass} aria-invalid={!!errors.fullName} autoComplete="name" required />
                      </Field>
                    </div>
                    <Field label={`${t('auth.email')} *`} htmlFor="onb-email" error={errors.email}>
                      <input
                        id="onb-email"
                        type="email"
                        value={p.email || ''}
                        readOnly={Boolean(account?.emailVerified && p.email)}
                        onChange={(e) => set('email')(e.target.value)}
                        placeholder="name@example.com"
                        className={cn(inputClass, account?.emailVerified && p.email && 'bg-muted/50 text-muted-foreground')}
                        aria-invalid={!!errors.email}
                        required
                      />
                    </Field>
                    <Field label="Mobile number *" htmlFor="onb-phone" error={errors.phone}>
                      <input id="onb-phone" type="tel" value={p.phone || ''} onChange={(e) => set('phone')(e.target.value)} placeholder="+91 98765 43210" className={inputClass} aria-invalid={!!errors.phone} required />
                    </Field>
                    <Field label="Date of birth *" htmlFor="dob" error={errors.dob}>
                      <input id="dob" type="date" value={p.dob} max={new Date().toISOString().slice(0, 10)} onChange={(e) => onDobChange(e.target.value)} className={inputClass} aria-invalid={!!errors.dob} required />
                    </Field>
                    <Field label="Age *" htmlFor="age" error={errors.age}>
                      <input id="age" inputMode="numeric" value={p.age} onChange={(e) => set('age')(e.target.value)} className={inputClass} aria-invalid={!!errors.age} required />
                    </Field>
                    <Field label="PIN code" htmlFor="onb-pin" error={errors.pinCode} optional={t('onb.optional')}>
                      <input id="onb-pin" inputMode="numeric" maxLength={6} value={p.pinCode || ''} onChange={(e) => set('pinCode')(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="e.g. 411001" className={inputClass} aria-invalid={!!errors.pinCode} />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field label="Address" htmlFor="onb-addr" error={errors.address} optional={t('onb.optional')}>
                        <input id="onb-addr" value={p.address || ''} onChange={(e) => set('address')(e.target.value)} placeholder="House / Street / Locality" className={inputClass} aria-invalid={!!errors.address} />
                      </Field>
                    </div>
                    <Field label="Gender" htmlFor="gender" optional={t('onb.optional')}>
                      <select id="gender" value={p.gender} onChange={(e) => set('gender')(e.target.value)} className={inputClass}>
                        <option value="">Select…</option>
                        {SELECTS.gender.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Location" htmlFor="location" optional={t('onb.optional')} hint="City and state, e.g. Pune, Maharashtra">
                      <input id="location" value={p.location} onChange={(e) => set('location')(e.target.value)} className={inputClass} autoComplete="address-level2" />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field label="Preferred language" htmlFor="language">
                        <select id="language" value={p.language} onChange={(e) => set('language')(e.target.value)} className={inputClass}>
                          {LANGUAGES.map((l) => (
                            <option key={l.code} value={l.label}>
                              {l.native} ({l.label})
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <StepIntro title={t('onb.intro1Title')} body={t('onb.intro1Body')} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <MedicalInput id="height" label="Height" unit="cm" value={p.height} onChange={set('height')} placeholder="163" />
                    <MedicalInput id="weight" label="Weight" unit="kg" value={p.weight} onChange={set('weight')} placeholder="61" />
                    <MedicalInput id="bloodGroup" label="Blood group" value={p.bloodGroup} onChange={set('bloodGroup')} options={SELECTS.bloodGroup} />
                    <MedicalInput id="bp" label="Blood pressure" unit="mmHg" value={p.bloodPressure} onChange={set('bloodPressure')} placeholder="120/80" />
                    <MedicalInput id="sugar" label="Blood glucose (fasting)" unit="mg/dL" value={p.bloodSugar} onChange={set('bloodSugar')} placeholder="95" />
                    <MedicalInput id="allergies" label="Allergies" value={p.allergies} onChange={set('allergies')} placeholder="e.g. Penicillin, peanuts" />
                    <MedicalInput id="conditions" label="Existing conditions" value={p.conditions} onChange={set('conditions')} placeholder="e.g. Asthma, thyroid" />
                    <MedicalInput id="meds" label="Current medicines" value={p.medications} onChange={set('medications')} placeholder="e.g. Metformin 500mg" />
                    <div className="sm:col-span-2">
                      <MedicalInput id="surgeries" label="Previous surgeries" value={p.previousSurgeries} onChange={set('previousSurgeries')} placeholder="e.g. Appendectomy (2019), or None" />
                    </div>
                  </div>
                  {(errors.height || errors.weight || errors.bloodPressure || errors.bloodSugar) && (
                    <p className="text-sm text-destructive" role="alert">
                      {errors.height || errors.weight || errors.bloodPressure || errors.bloodSugar}
                    </p>
                  )}
                </>
              )}

              {step === 2 && (
                <>
                  <StepIntro title={t('onb.intro2Title')} body={t('onb.intro2Body')} />
                  <div className="flex flex-col gap-7 rounded-3xl border border-border bg-card p-6">
                    <SelectRow label="Food preference" options={SELECTS.food} value={p.food} onChange={set('food')} />
                    <Field label="Dietary restrictions" htmlFor="restrictions" optional={t('onb.optional')}>
                      <input
                        id="restrictions"
                        value={p.dietaryRestrictions}
                        onChange={(e) => set('dietaryRestrictions')(e.target.value)}
                        className={inputClass}
                        placeholder="e.g. Lactose-free, low-sodium, nut allergy"
                      />
                    </Field>
                    <SelectRow label="Sleep routine" options={SELECTS.sleepRoutine} value={p.sleepRoutine} onChange={set('sleepRoutine')} />
                    <SelectRow label="Activity level" options={SELECTS.activityLevel} value={p.activityLevel} onChange={set('activityLevel')} />
                    <SelectRow label="Daily water intake" options={SELECTS.waterIntake} value={p.waterIntake} onChange={set('waterIntake')} />
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <StepIntro title={t('onb.intro3Title')} body={t('onb.intro3Body')} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    {GOALS.map((g) => {
                      const on = p.goals.includes(g)
                      return (
                        <button
                          key={g}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set('goals')(on ? p.goals.filter((x) => x !== g) : [...p.goals, g])}
                          className={cn(
                            'flex cursor-pointer items-center justify-between rounded-2xl border p-5 text-left transition',
                            on ? 'border-primary bg-secondary' : 'border-border bg-card hover:border-primary/40',
                          )}
                        >
                          <span className="font-medium text-foreground">{g}</span>
                          <span className={cn('flex size-6 items-center justify-center rounded-full border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                            {on && <Check className="size-3.5" />}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              {step === 4 && (
                <>
                  <StepIntro title={t('onb.intro4Title')} body={t('onb.intro4Body')} />
                  <dl className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
                    {reviewRows.map(([label, value, s]) => (
                      <div key={label} className="flex items-center justify-between gap-4 px-5 py-3.5">
                        <dt className="text-sm text-muted-foreground">{label}</dt>
                        <dd className="flex items-center gap-3 text-right text-sm">
                          <span className={!value || value === 'unknown' || value === 'later' ? 'text-accent-foreground/80 italic' : 'font-medium text-foreground'}>
                            {displayValue(value, { unknown: t('onb.dontKnow'), later: t('onb.addLater'), empty: t('onb.notProvided') })}
                          </span>
                          <button type="button" onClick={() => setStep(s)} className="cursor-pointer text-xs font-medium text-primary underline-offset-4 hover:underline">
                            {t('onb.edit')}
                          </button>
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <div className="flex flex-col gap-3 rounded-3xl border border-border bg-secondary/40 p-5">
                    <div className="flex items-center gap-2 text-sm font-medium text-primary">
                      <ShieldCheck className="size-4" /> {t('onb.consentTitle')}
                    </div>
                    <label className="flex cursor-pointer items-start gap-3 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={Boolean(p.consent?.healthDataGranted)}
                        onChange={(e) =>
                          setP((s) => ({
                            ...s,
                            consent: {
                              healthDataGranted: e.target.checked,
                              aiContextGranted: s.consent?.aiContextGranted ?? true,
                              version: '1.0',
                            },
                          }))
                        }
                        className="mt-0.5 size-4 accent-[var(--primary)]"
                      />
                      <span>{t('onb.consentHealth')}</span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-3 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={p.consent?.aiContextGranted ?? true}
                        onChange={(e) =>
                          setP((s) => ({
                            ...s,
                            consent: {
                              healthDataGranted: s.consent?.healthDataGranted ?? false,
                              aiContextGranted: e.target.checked,
                              version: '1.0',
                            },
                          }))
                        }
                        className="mt-0.5 size-4 accent-[var(--primary)]"
                      />
                      <span>{t('onb.consentAi')}</span>
                    </label>
                    {errors.consent && (
                      <p className="text-xs text-destructive" role="alert">
                        {errors.consent}
                      </p>
                    )}
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
            <Btn variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ArrowLeft /> {t('onb.back')}
            </Btn>
            <div className="flex gap-2">
              {step > 0 && step < 4 && (
                <Btn variant="outline" onClick={() => setStep((s) => s + 1)}>
                  {t('onb.skip')}
                </Btn>
              )}
              {step < 4 ? (
                <Btn onClick={next}>
                  {t('onb.next')} <ArrowRight />
                </Btn>
              ) : (
                <Btn onClick={finish} disabled={saving}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />} {t('onb.finish')}
                </Btn>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

function StepIntro({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-display text-3xl text-balance text-primary sm:text-4xl md:text-5xl">{title}</h1>
      <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">{body}</p>
    </div>
  )
}
