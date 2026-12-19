'use client'

import { motion } from 'framer-motion'
import { Bell, Check, Clock, Minus, Moon, Plus, Volume2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { Pictogram } from '@/components/healix/pictograms'
import { ProgressRing } from '@/components/healix/progress-ring'
import { Btn, Card, CollapsibleCard, Field, Modal, inputClass } from '@/components/healix/ui'
import { ALARM_SOUNDS, ensureNotificationPermission, playAlarmSound, unlockAlarmAudio, type AlarmSoundId } from '@/lib/alarm'
import { dispatchHealixAlarmTest } from '@/components/healix/alarm-runner'
import { getLangMeta } from '@/lib/i18n'
import {
  CHALLENGES,
  SLEEP_GOAL,
  STEP_GOAL,
  WATER_GOAL,
  completedChallenges,
  emptyDay,
  shiftDate,
  type UserData,
} from '@/lib/health'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

export function useToday() {
  const { data, today } = useApp()
  return data?.days[today] ?? emptyDay()
}

export function weekSeries(data: UserData, today: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = shiftDate(today, i - 6)
    const day = data.days[d] ?? emptyDay()
    const [y, m, dd] = d.split('-').map(Number)
    return {
      date: d,
      label: new Date(y, m - 1, dd).toLocaleDateString('en-IN', { weekday: 'short' }),
      water: day.water,
      sleep: day.sleep ?? 0,
      steps: day.steps ?? 0,
      activeMin: day.activeMin ?? 0,
      meals: day.meals.length,
      kcal: day.meals.reduce((s, x) => s + x.kcal, 0),
    }
  })
}

export function HydrationTracker({ compact }: { compact?: boolean }) {
  const { data, addWater, setWaterGoal, updateProfile, lang, t, tr } = useApp()
  const day = useToday()
  const goal = data?.profile.waterGoalGlasses || WATER_GOAL
  const glassMl = data?.profile.waterGlassMl || 250
  const fluidRestricted = Boolean(data?.profile.fluidRestrictionEnabled)
  const pct = day.water / goal
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalVal, setGoalVal] = useState(String(goal))
  const [mlVal, setMlVal] = useState(String(glassMl))
  const [restricted, setRestricted] = useState(fluidRestricted)
  const [restrictionNote, setRestrictionNote] = useState(data?.profile.fluidRestrictionNote || '')
  const rs = data?.profile.reminderSettings || {}
  const hydrationEnabled = Boolean(rs.hydrationEnabled)
  const hydrationIntervalMin = rs.hydrationIntervalMin || 90
  const hydrationStartTime = rs.hydrationStartTime || '08:00'
  const hydrationEndTime = rs.hydrationEndTime || '21:00'
  const hydrationSound: AlarmSoundId = (rs.hydrationSound as AlarmSoundId) || 'water-drop'
  const speakAlerts = rs.speakAlerts !== false
  const [nextReminderLabel, setNextReminderLabel] = useState('')

  useEffect(() => {
    if (compact || !hydrationEnabled) {
      setNextReminderLabel('')
      return
    }
    const updateCountdown = () => {
      const raw = typeof window !== 'undefined' ? Number(localStorage.getItem('healix:nextWaterAt') || 0) : 0
      const target = raw > Date.now() ? raw : Date.now() + hydrationIntervalMin * 60 * 1000
      if (raw <= Date.now() && typeof window !== 'undefined') {
        localStorage.setItem('healix:nextWaterAt', String(target))
      }
      const minsLeft = Math.max(1, Math.round((target - Date.now()) / 60000))
      const dt = new Date(target)
      const hhmm = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      setNextReminderLabel(`${hhmm} (${minsLeft} min)`)
    }
    updateCountdown()
    const id = setInterval(updateCountdown, 30000)
    return () => clearInterval(id)
  }, [compact, hydrationEnabled, hydrationIntervalMin])

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Pictogram name="hydration" className="size-6 text-primary" />
          <div>
            <h3 className="font-medium text-foreground">{t('dash.hydration')}</h3>
            <p className="text-[11px] text-muted-foreground">{(day.water * glassMl).toLocaleString('en-IN')} ml ({glassMl} ml/glass)</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">
            <span className="font-serif text-2xl text-primary">{day.water}</span> / {goal} {t('dash.glasses')}
          </span>
          {!compact && (
            <button
              type="button"
              onClick={() => {
                setGoalVal(String(goal))
                setMlVal(String(glassMl))
                setRestricted(fluidRestricted)
                setRestrictionNote(data?.profile.fluidRestrictionNote || '')
                setGoalOpen(true)
              }}
              className="cursor-pointer rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary"
            >
              {tr('Settings')}
            </button>
          )}
        </div>
      </div>
      {fluidRestricted && (
        <p className="rounded-2xl bg-accent/15 px-3 py-2 text-xs text-accent-foreground">
          Medical fluid limit active{data?.profile.fluidRestrictionNote ? `: ${data.profile.fluidRestrictionNote}` : ''}. Follow your doctor’s prescribed fluid intake.
        </p>
      )}
      <div className="flex items-end gap-1.5" aria-hidden="true">
        {Array.from({ length: Math.min(12, goal) }, (_, i) => (
          <div key={i} className={cn('relative flex-1 overflow-hidden rounded-b-lg rounded-t-sm border border-primary/20 bg-secondary/40', compact ? 'h-10' : 'h-14')}>
            <motion.div className="absolute inset-x-0 bottom-0 bg-primary/80" initial={false} animate={{ height: i < day.water ? '100%' : '0%' }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Btn variant="outline" size="sm" onClick={() => addWater(-1)} disabled={day.water === 0} aria-label="Remove a glass">
          <Minus />
        </Btn>
        <Btn
          size="sm"
          className="flex-1"
          onClick={async () => {
            await addWater(1)
            if (fluidRestricted) {
              toast(`${day.water + 1} glasses logged (${(day.water + 1) * glassMl} ml)`)
            } else if (day.water + 1 === goal) {
              toast.success('Hydration goal reached · +20 pts', { description: 'Lovely consistency today.' })
            } else {
              toast(`+2 pts · ${day.water + 1} glasses`)
            }
          }}
        >
          <Plus /> {t('dash.addGlass')}
        </Btn>
      </div>
      {!fluidRestricted && pct >= 1 && <p className="text-xs text-primary">{tr('Goal reached — anything more is up to how you feel.')}</p>}

      {!compact && (
        <CollapsibleCard
          title={tr('Hourly water reminder & alarm')}
          subtitle={
            hydrationEnabled && nextReminderLabel
              ? `${tr('Next reminder')}: ${nextReminderLabel}`
              : tr('Set an interval chime every 1 hr or 1.5 hrs')
          }
          icon={<Bell className="size-4 shrink-0 text-primary" />}
          badge={
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', hydrationEnabled ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground')}>
              {hydrationEnabled ? tr('On') : tr('Paused')}
            </span>
          }
          mobileCollapsed
          className="border-border bg-secondary/35 p-3.5 sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">{tr('Enable interval alarms')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={hydrationEnabled}
              aria-label={tr('Hourly water reminder')}
              onClick={async () => {
                unlockAlarmAudio()
                const nextOn = !hydrationEnabled
                if (nextOn && typeof window !== 'undefined') {
                  localStorage.setItem('healix:nextWaterAt', String(Date.now() + hydrationIntervalMin * 60 * 1000))
                }
                const ok = await updateProfile({ reminderSettings: { hydrationEnabled: nextOn } })
                if (!ok) return
                if (nextOn) {
                  await ensureNotificationPermission()
                  playAlarmSound(hydrationSound, { repeatCount: 1 })
                }
                toast.success(nextOn ? tr('Water reminders activated & saved') : tr('Water reminders paused'))
              }}
              className={cn('relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition', hydrationEnabled ? 'bg-primary' : 'bg-muted')}
            >
              <span className={cn('absolute top-0.5 size-5 rounded-full bg-card shadow transition-all', hydrationEnabled ? 'left-5' : 'left-0.5')} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: tr('Every 1 hr'), mins: 60 },
              { label: tr('Every 1.5 hrs'), mins: 90 },
              { label: tr('Every 2 hrs'), mins: 120 },
            ].map((opt) => (
              <button
                key={opt.mins}
                type="button"
                onClick={async () => {
                  unlockAlarmAudio()
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('healix:nextWaterAt', String(Date.now() + opt.mins * 60 * 1000))
                  }
                  const ok = await updateProfile({ reminderSettings: { hydrationIntervalMin: opt.mins, hydrationEnabled: true } })
                  if (ok) {
                    await ensureNotificationPermission()
                    playAlarmSound(hydrationSound, { repeatCount: 1 })
                    toast.success(`${tr('Water alarm set for')} ${opt.label}`)
                  }
                }}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition',
                  hydrationIntervalMin === opt.mins && hydrationEnabled
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:border-primary/40',
                )}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={async () => {
                unlockAlarmAudio()
                const ok = await updateProfile({
                  reminderSettings: { hydrationStartTime: '00:00', hydrationEndTime: '23:59', hydrationEnabled: true },
                })
                if (ok) toast.success(tr('Active 24 hours all day'))
              }}
              className={cn(
                'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition',
                hydrationStartTime === '00:00' && hydrationEndTime === '23:59'
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/40',
              )}
            >
              {tr('24h active')}
            </button>
          </div>

          {(() => {
            const nowStr = new Date().toTimeString().slice(0, 5)
            const inside =
              hydrationStartTime === '00:00' && hydrationEndTime === '23:59'
                ? true
                : hydrationStartTime < hydrationEndTime
                  ? nowStr >= hydrationStartTime && nowStr <= hydrationEndTime
                  : nowStr >= hydrationStartTime || nowStr <= hydrationEndTime
            if (hydrationEnabled && !inside) {
              return (
                <p className="rounded-xl bg-amber-500/15 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  {tr('Current time is outside your active hydration hours. Click "24h active" or adjust "Active from/until" so alarms ring right now.')}
                </p>
              )
            }
            return null
          })()}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label={tr('Active from')} htmlFor="wat-start">
              <input
                id="wat-start"
                type="time"
                value={hydrationStartTime}
                onChange={(e) => void updateProfile({ reminderSettings: { hydrationStartTime: e.target.value } })}
                className={inputClass}
              />
            </Field>
            <Field label={tr('Active until')} htmlFor="wat-end">
              <input
                id="wat-end"
                type="time"
                value={hydrationEndTime}
                onChange={(e) => void updateProfile({ reminderSettings: { hydrationEndTime: e.target.value } })}
                className={inputClass}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label={tr('Alarm sound')} htmlFor="wat-sound">
                <select
                  id="wat-sound"
                  value={hydrationSound}
                  onChange={(e) => {
                    const s = e.target.value as AlarmSoundId
                    unlockAlarmAudio()
                    void updateProfile({ reminderSettings: { hydrationSound: s } })
                    playAlarmSound(s, {
                      repeatCount: 1,
                      speak: speakAlerts,
                      voiceText: tr('Time to drink water'),
                      speechLang: getLangMeta(lang).speechLang,
                    })
                  }}
                  className={inputClass}
                >
                  {ALARM_SOUNDS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {tr(s.label)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Btn
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                unlockAlarmAudio()
                await ensureNotificationPermission()
                dispatchHealixAlarmTest({
                  kind: 'hydration',
                  title: tr('Water intake reminder'),
                  body: tr('Time to drink a glass of water to stay hydrated.'),
                  sound: hydrationSound,
                  speak: speakAlerts,
                  speechLang: getLangMeta(lang).speechLang,
                })
              }}
            >
              <Volume2 className="size-3.5" /> {tr('Test alarm')}
            </Btn>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={speakAlerts}
              onChange={(e) => void updateProfile({ reminderSettings: { speakAlerts: e.target.checked } })}
              className="size-3.5 accent-[var(--primary)]"
            />
            <span>{tr('Also speak reminder message aloud ("Time to drink water")')}</span>
          </label>
        </CollapsibleCard>
      )}

      <Modal open={goalOpen} onClose={() => setGoalOpen(false)} title={tr('Hydration settings')} description={tr('Customize your daily target, glass size, or medical fluid restriction.')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const g = Math.max(4, Math.min(16, Math.round(Number(goalVal) || 8)))
            const ml = Math.max(100, Math.min(1000, Math.round(Number(mlVal) || 250)))
            await setWaterGoal(g)
            await updateProfile({
              waterGlassMl: ml,
              fluidRestrictionEnabled: restricted,
              fluidRestrictionNote: restrictionNote.trim(),
            })
            toast.success(`Hydration settings updated (${g} × ${ml} ml)`)
            setGoalOpen(false)
          }}
          className="flex flex-col gap-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Glasses per day" htmlFor="water-goal">
              <input id="water-goal" type="number" min={4} max={16} value={goalVal} onChange={(e) => setGoalVal(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Glass size (ml)" htmlFor="water-ml">
              <input id="water-ml" type="number" min={100} max={1000} step={25} value={mlVal} onChange={(e) => setMlVal(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>I have a doctor-advised fluid restriction (e.g. kidney or heart condition)</span>
          </label>
          {restricted && (
            <Field label="Fluid limit note" htmlFor="fluid-note">
              <input id="fluid-note" value={restrictionNote} onChange={(e) => setRestrictionNote(e.target.value)} placeholder="e.g. Max 1.5L/day per nephrologist" className={inputClass} />
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setGoalOpen(false)}>{t('common.cancel')}</Btn>
            <Btn type="submit">{t('common.save')}</Btn>
          </div>
        </form>
      </Modal>
    </Card>
  )
}

export function LogDayModal({ open, onClose, field }: { open: boolean; onClose: () => void; field: 'sleep' | 'activity' }) {
  const { logDay, t, tr } = useApp()
  const day = useToday()
  const [sleep, setSleep] = useState(String(day.sleep ?? ''))
  const [steps, setSteps] = useState(String(day.steps ?? ''))
  const [active, setActive] = useState(String(day.activeMin ?? ''))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (field === 'sleep') {
      const v = Number(sleep)
      if (!(v >= 0 && v <= 16)) return setError('Enter hours between 0 and 16.')
      setSaving(true)
      await logDay({ sleep: Math.round(v * 10) / 10 })
      setSaving(false)
      toast.success('Sleep logged · +5 pts')
    } else {
      const s = Number(steps)
      const a = Number(active)
      if (!(s >= 0 && s <= 60000)) return setError('Steps should be between 0 and 60,000.')
      if (!(a >= 0 && a <= 600)) return setError('Active minutes should be between 0 and 600.')
      setSaving(true)
      await logDay({ steps: Math.round(s), activeMin: Math.round(a) })
      setSaving(false)
      toast.success('Activity logged · +5 pts')
    }
    setError('')
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={field === 'sleep' ? tr('Log last night’s sleep') : tr('Log today’s activity')} description={tr('Approximate is perfectly fine.')}>
      <form onSubmit={save} className="flex flex-col gap-4">
        {field === 'sleep' ? (
          <Field label={tr('Hours slept')} htmlFor="sleep-h" error={error}>
            <input id="sleep-h" inputMode="decimal" value={sleep} onChange={(e) => setSleep(e.target.value)} className={inputClass} placeholder="7.5" autoFocus />
          </Field>
        ) : (
          <>
            <Field label={tr('Steps')} htmlFor="steps">
              <input id="steps" inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} className={inputClass} placeholder="6500" autoFocus />
            </Field>
            <Field label={tr('Active minutes')} htmlFor="active" error={error} hint={tr('Walking, yoga, cycling, dancing — any movement counts.')}>
              <input id="active" inputMode="numeric" value={active} onChange={(e) => setActive(e.target.value)} className={inputClass} placeholder="30" />
            </Field>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>{t('common.cancel')}</Btn>
          <Btn type="submit" disabled={saving}>{t('common.save')}</Btn>
        </div>
      </form>
    </Modal>
  )
}

export function SleepCard() {
  const { t, tr } = useApp()
  const day = useToday()
  const [open, setOpen] = useState(false)
  const sleep = day.sleep
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Pictogram name="brain" className="size-6 text-primary" />
          <h3 className="font-medium text-foreground">{t('dash.sleep')}</h3>
        </div>
        <Btn variant="secondary" size="sm" onClick={() => setOpen(true)}>
          {sleep === undefined ? tr('Log') : tr('Edit')}
        </Btn>
      </div>
      <div className="flex items-center gap-5">
        <ProgressRing value={(sleep ?? 0) / SLEEP_GOAL} size={88} stroke={8} color="var(--chart-3)" label={t('dash.sleep')}>
          <Moon className="size-5 text-primary" aria-hidden="true" />
        </ProgressRing>
        <div className="flex flex-col">
          {sleep === undefined ? (
            <span className="text-sm text-muted-foreground">{tr('Not logged yet')}</span>
          ) : (
            <span className="font-serif text-4xl text-primary">
              {sleep}
              <span className="ml-1 font-sans text-sm text-muted-foreground">{t('dash.hours')}</span>
            </span>
          )}
          <span className="text-xs text-muted-foreground">{tr('Gentle goal')} · {SLEEP_GOAL}h</span>
        </div>
      </div>
      <LogDayModal open={open} onClose={() => setOpen(false)} field="sleep" />
    </Card>
  )
}

export function ActivityCard() {
  const { t, tr } = useApp()
  const day = useToday()
  const [open, setOpen] = useState(false)
  const steps = day.steps ?? 0
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Pictogram name="activity" className="size-6 text-primary" />
          <h3 className="font-medium text-foreground">{t('dash.activity')}</h3>
        </div>
        <Btn variant="secondary" size="sm" onClick={() => setOpen(true)}>{tr('Log')}</Btn>
      </div>
      <div className="flex items-center gap-5">
        <ProgressRing value={steps / STEP_GOAL} size={88} stroke={8} color="var(--coral)" label={t('dash.activity')}>
          <span className="text-xs font-semibold text-primary">{Math.round((steps / STEP_GOAL) * 100)}%</span>
        </ProgressRing>
        <div className="flex flex-col">
          <span className="font-serif text-4xl text-primary">{steps.toLocaleString('en-IN')}</span>
          <span className="text-xs text-muted-foreground">
            {t('dash.steps')} · {day.activeMin ?? 0} {tr('active min')}
          </span>
        </div>
      </div>
      <LogDayModal open={open} onClose={() => setOpen(false)} field="activity" />
    </Card>
  )
}

export function ChallengesList() {
  const { data, today, toggleManualChallenge, t, tr } = useApp()
  if (!data) return null
  const goal = data.profile.waterGoalGlasses || WATER_GOAL
  const done = completedChallenges(data, today, goal)
  const day = data.days[today] ?? emptyDay()
  const progress: Record<string, number> = {
    hydration: day.water / goal,
    eating: day.meals.length / 3,
    movement: (day.activeMin ?? 0) / 30,
    sleep: done.includes('sleep') ? 1 : 0,
  }
  return (
    <ul className="flex flex-col divide-y divide-border">
      {CHALLENGES.map((c) => {
        const complete = done.includes(c.id)
        return (
          <li key={c.id} className="flex items-center gap-4 py-3.5">
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full border transition', complete ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground')}>
              {complete ? <Check className="size-4" /> : <Clock className="size-4" />}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={cn('text-sm font-medium', complete ? 'text-primary' : 'text-foreground')}>{tr(c.title)}</span>
                <span className="shrink-0 text-xs text-muted-foreground">+{c.points} {t('common.points')}</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                  <motion.div className="h-full rounded-full bg-primary" initial={false} animate={{ width: `${Math.min(1, progress[c.id]) * 100}%` }} />
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{tr(c.detail)}</span>
              </div>
            </div>
            {!c.auto && (
              <Btn
                variant={complete ? 'outline' : 'secondary'}
                size="sm"
                onClick={async () => {
                  await toggleManualChallenge(c.id)
                  if (!complete) toast.success(`${c.title} · +${c.points} pts`)
                }}
                aria-pressed={complete}
              >
                {complete ? <X /> : <Check />}
                <span className="sr-only sm:not-sr-only">{complete ? 'Undo' : t('common.complete')}</span>
              </Btn>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const tooltipStyle = {
  background: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: 14,
  fontSize: 12,
  color: 'var(--foreground)',
}

export function WeeklyChart({ metric, height = 220 }: { metric: 'water' | 'sleep' | 'steps' | 'activeMin' | 'kcal'; height?: number }) {
  const { data, today } = useApp()
  if (!data) return null
  const series = weekSeries(data, today)
  const colors = { water: 'var(--primary)', sleep: 'var(--chart-3)', steps: 'var(--coral)', activeMin: 'var(--coral)', kcal: 'var(--primary)' }
  const unit = { water: 'glasses', sleep: 'h', steps: 'steps', activeMin: 'min', kcal: 'kcal' }[metric]
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {metric === 'sleep' || metric === 'kcal' ? (
          <AreaChart data={series} margin={{ top: 10, right: 6, left: -22, bottom: 0 }}>
            <defs>
              <linearGradient id={`fill-${metric}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors[metric]} stopOpacity={0.35} />
                <stop offset="100%" stopColor={colors[metric]} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} ${unit}`, metric]} />
            <Area type="monotone" dataKey={metric} stroke={colors[metric]} strokeWidth={2.5} fill={`url(#fill-${metric})`} />
          </AreaChart>
        ) : (
          <BarChart data={series} margin={{ top: 10, right: 6, left: -22, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
            <Tooltip cursor={{ fill: 'var(--muted)' }} contentStyle={tooltipStyle} formatter={(v) => [`${Number(v).toLocaleString('en-IN')} ${unit}`, metric]} />
            <Bar dataKey={metric} fill={colors[metric]} radius={[8, 8, 8, 8]} maxBarSize={28} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  )
}
