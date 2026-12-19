'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Award, BarChart3, Calendar, Check, Flame, Phone, PieChart, ShieldAlert, Sparkles, Trophy, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PictogramBadge } from '@/components/healix/pictograms'
import { ProgressRing } from '@/components/healix/progress-ring'
import { ActivityCard, ChallengesList, HydrationTracker, SleepCard, WeeklyChart } from '@/components/healix/trackers'
import { Btn, Card, Chip, Modal, Tabs } from '@/components/healix/ui'
import { apiFetch } from '@/lib/api'
import { HEALTH_PICTOGRAMS, MODULES, type PictogramName } from '@/lib/demo-data'
import {
  BADGES,
  CHALLENGES,
  SLEEP_GOAL,
  STEP_GOAL,
  WATER_GOAL,
  badgeProgress,
  completedChallenges,
  currentStreak,
  emptyDay,
  isMissingValue,
  totalPoints,
  type UserData,
} from '@/lib/health'
import { dosesFor, formatTime } from '@/lib/medicines'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

function greetingKey() {
  const h = new Date().getHours()
  return h < 12 ? 'dash.greetingMorning' : h < 17 ? 'dash.greetingAfternoon' : 'dash.greetingEvening'
}

type InsightItem = { title: string; body: string; href: string; icon: PictogramName }

function buildFallbackInsights(data: UserData, today: string): InsightItem[] {
  const day = data.days[today] ?? emptyDay()
  const goal = data.profile.waterGoalGlasses || WATER_GOAL
  const insights: InsightItem[] = []
  const missing = (['bloodSugar', 'bloodPressure', 'bloodGroup', 'weight'] as const).filter((k) => isMissingValue(data.profile[k]))
  if (missing.length) {
    insights.push({
      title: 'A few health details are still missing',
      body: `Your ${missing.map((m) => m.replace(/([A-Z])/g, ' $1').toLowerCase()).join(', ')} ${missing.length > 1 ? 'are' : 'is'} not recorded. Healix won’t assume they’re normal — add them when you next have a reading.`,
      href: '/profile',
      icon: 'heart',
    })
  }
  if (day.water < goal / 2 && new Date().getHours() >= 13) {
    insights.push({
      title: 'Hydration is running a little low',
      body: `You’re at ${day.water} of ${goal} glasses past midday. Keeping a bottle nearby often helps.`,
      href: '/diet?tab=hydration',
      icon: 'hydration',
    })
  }
  const sleeps = Object.values(data.days)
    .map((d) => d.sleep)
    .filter((s): s is number => s !== undefined)
    .slice(-7)
  if (sleeps.length >= 3) {
    const avg = sleeps.reduce((a, b) => a + b, 0) / sleeps.length
    insights.push({
      title: avg >= SLEEP_GOAL ? 'Your sleep has been steady' : 'Sleep has been a little short',
      body:
        avg >= SLEEP_GOAL
          ? `You’ve averaged ${avg.toFixed(1)}h recently. A consistent wake-up time keeps that rhythm.`
          : `You’re averaging ${avg.toFixed(1)}h. Dimming screens 30 minutes before bed can make falling asleep easier.`,
      href: '/diet?tab=sleep',
      icon: 'brain',
    })
  }
  if (insights.length === 0) {
    insights.push({
      title: 'Start logging today’s wellness',
      body: 'Log water, sleep, meals or medicines to unlock personalised trends and AI insights based on your actual habits.',
      href: '/diet',
      icon: 'activity',
    })
  }
  return insights.slice(0, 3)
}

export function Dashboard() {
  const { data, today, t, tr, lang, setDose, account } = useApp()
  const [trend, setTrend] = useState<'water' | 'sleep' | 'steps'>('steps')
  const [dismissed, setDismissed] = useState<string[]>([])
  const [aiInsights, setAiInsights] = useState<InsightItem[] | null>(null)
  const [insightSource, setInsightSource] = useState<'gemini' | 'summary'>('summary')
  const [rewardOpen, setRewardOpen] = useState(false)
  const [compareGoal, setCompareGoal] = useState<'weight_loss' | 'weight_gain' | 'wellness'>('weight_loss')
  const [mobileHub, setMobileHub] = useState<'today' | 'vitals' | 'reports'>('today')

  useEffect(() => {
    let active = true
    apiFetch<{ source: string; insights: InsightItem[] }>(`/api/assistant/insights?lang=${lang}`)
      .then((res) => {
        if (!active) return
        if (res.source === 'gemini' && res.insights?.length) {
          setAiInsights(res.insights)
          setInsightSource('gemini')
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [lang])

  if (!data) return null

  const day = data.days[today] ?? emptyDay()
  const waterGoal = data.profile.waterGoalGlasses || WATER_GOAL
  const done = completedChallenges(data, today, waterGoal)
  const streak = currentStreak(data, today)
  const points = totalPoints(data)
  const todayPts = data.points.filter((p) => p.date === today).reduce((s, p) => s + p.points, 0)
  const doses = dosesFor(data, today)
  const taken = doses.filter((d) => d.status === 'taken').length
  const wellness =
    (Math.min(1, day.water / waterGoal) +
      Math.min(1, (day.steps ?? 0) / STEP_GOAL) +
      Math.min(1, (day.sleep ?? 0) / SLEEP_GOAL) +
      done.length / CHALLENGES.length) /
    4
  const insights = (aiInsights ?? buildFallbackInsights(data, today)).filter((i) => !dismissed.includes(i.title))
  const progress = badgeProgress(data)
  const level = Math.floor(points / 100) + 1
  const levelPct = points % 100
  const unlockedCount = Object.values(progress).filter((p) => p.value >= p.target).length
  const firstName = (data.profile.fullName || account?.name || '').split(' ')[0]
  const upcomingAppointments = (data.appointments || []).filter((a) => a.status !== 'cancelled' && a.date >= today).slice(0, 3)

  return (
    <div className="flex w-full min-w-0 flex-col gap-4 sm:gap-6 md:gap-10">
      {/* Welcome */}
      <section className="grid min-w-0 gap-3 sm:gap-4 md:gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex w-full min-w-0 flex-col justify-between gap-4 overflow-hidden rounded-2xl bg-primary p-4 text-primary-foreground sm:gap-6 sm:rounded-[2rem] sm:p-7 md:p-9">
          <div className="flex min-w-0 items-start justify-between gap-2.5 sm:gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-2">
              <p className="text-xs opacity-80 sm:text-sm">{t(greetingKey())},</p>
              <h1 className="text-display break-words text-3xl text-balance sm:text-5xl md:text-6xl">{firstName || 'Friend'}.</h1>
              <p className="max-w-md text-xs leading-relaxed opacity-85 sm:text-base">
                {done.length === CHALLENGES.length
                  ? tr('Every daily challenge is complete. Rest well — you’ve earned it.')
                  : tr(`${done.length}/${CHALLENGES.length} challenges done today. Small steps count.`)}
              </p>
            </div>
            {/* Compact Mobile Ring Badge */}
            <div className="flex shrink-0 flex-col items-center rounded-2xl bg-primary-foreground/12 px-2.5 py-2 text-center sm:hidden">
              <span className="font-serif text-xl leading-none">{Math.round(wellness * 100)}%</span>
              <span className="mt-0.5 text-[10px] whitespace-nowrap opacity-80">{points} pts · {streak}🔥</span>
            </div>
          </div>
          <div className="flex min-w-0 w-full flex-wrap gap-1.5 sm:gap-2">
            {HEALTH_PICTOGRAMS.map((p) => (
              <Link key={p.label} href={p.href} className="group flex shrink-0 items-center gap-1.5 rounded-full bg-primary-foreground/12 p-1 pr-2.5 text-[11px] transition hover:bg-primary-foreground/20 sm:gap-2 sm:p-1.5 sm:pr-3.5 sm:text-xs" title={tr(p.label)}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-foreground text-primary sm:size-7">
                  <PictogramBadge name={p.icon} size="xs" bare />
                </span>
                <span className="whitespace-nowrap">{tr(p.label)}</span>
              </Link>
            ))}
          </div>
        </div>

        <Card className="hidden items-center gap-5 text-center sm:flex sm:flex-row sm:gap-6 sm:text-left">
          <ProgressRing value={wellness} size={128} stroke={11} label={t('dash.todayProgress')}>
            <div className="flex flex-col items-center">
              <span className="font-serif text-3xl text-primary sm:text-4xl">{Math.round(wellness * 100)}%</span>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">today</span>
            </div>
          </ProgressRing>
          <dl className="grid w-full flex-1 grid-cols-2 gap-4 sm:flex sm:flex-col">
            <div>
              <dt className="text-xs text-muted-foreground">{t('dash.points')}</dt>
              <dd className="font-serif text-2xl text-primary sm:text-3xl">
                {points.toLocaleString('en-IN')}
                <span className="ml-1.5 font-sans text-xs text-accent-foreground">+{todayPts} today</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('dash.streak')}</dt>
              <dd className="flex items-center justify-center gap-2 font-serif text-2xl text-primary sm:justify-start sm:text-3xl">
                <Flame className="size-5 text-coral" aria-hidden="true" /> {streak}
              </dd>
            </div>
            <Link href="/journey" className="col-span-2 inline-flex items-center justify-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline sm:justify-start">
              {t('nav.journey')} <ArrowRight className="size-3.5" />
            </Link>
          </dl>
        </Card>
      </section>

      {/* Mobile Hub Switcher: keep dashboard focused without 6 screens of scrolling */}
      <div className="lg:hidden">
        <Tabs
          tabs={[
            { id: 'today', label: tr('Today') },
            { id: 'vitals', label: tr('Vitals & Rewards') },
            { id: 'reports', label: tr('Reports & Care') },
          ]}
          value={mobileHub}
          onChange={setMobileHub}
          className="w-full"
        />
      </div>

      {/* Highlighted Gamified Rewards & Before/After Progress */}
      <section className={cn('grid gap-4 lg:grid-cols-[1.15fr_0.85fr]', mobileHub !== 'vitals' && 'hidden lg:grid')}>
        {/* Gamified Rewards, Level & Congratulations Pop-Up */}
        <Card className="relative overflow-hidden border-primary/25 bg-gradient-to-br from-secondary/60 via-card to-accent/25">
          <div className="pointer-events-none absolute -right-4 -bottom-4 opacity-[0.08]" aria-hidden="true">
            <Trophy className="size-40 text-primary" />
          </div>
          <div className="relative z-10 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
                  <Trophy className="size-6" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                    {tr('Rewards & Wellness Level')}
                  </p>
                  <h2 className="font-serif text-2xl text-foreground">
                    {tr('Level')} {level} · {points} {tr('XP')}
                  </h2>
                </div>
              </div>
              <Btn type="button" size="sm" onClick={() => setRewardOpen(true)}>
                <Award className="size-3.5" /> {tr('View Rewards & Milestone')}
              </Btn>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs font-medium text-muted-foreground">
                <span>{tr('Progress to Level')} {level + 1}</span>
                <span className="text-primary">{levelPct}/100 XP</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(8, levelPct)}%` }} />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 font-medium text-primary shadow-xs">
                <Flame className="size-3.5 text-coral" /> {streak} {tr('day streak')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 font-medium text-primary shadow-xs">
                <Sparkles className="size-3.5" /> {unlockedCount}/{BADGES.length} {tr('badges unlocked')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 font-medium text-foreground shadow-xs">
                +{todayPts} {tr('pts earned today')}
              </span>
            </div>
          </div>
        </Card>

        {/* Before & After Wellness Comparison (Weight Loss / Weight Gain / General Wellness) */}
        {(() => {
          const weightLogs = (data.healthReadings || [])
            .filter((r) => r.type === 'weight')
            .sort((a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime())
          const baselineW = weightLogs[0] ? `${weightLogs[0].value} ${weightLogs[0].unit || 'kg'}` : data.profile.weight ? `${data.profile.weight} kg` : tr('Not set')
          const currentW = weightLogs.length > 0 ? `${weightLogs[weightLogs.length - 1].value} ${weightLogs[weightLogs.length - 1].unit || 'kg'}` : baselineW

          const dayEntries = Object.entries(data.days).sort(([a], [b]) => a.localeCompare(b))
          const firstDay = dayEntries[0]?.[1]
          const avgWaterRecent = dayEntries.slice(-3).reduce((s, [, d]) => s + d.water, 0) / Math.max(1, dayEntries.slice(-3).length)
          const avgSleepRecent = dayEntries.slice(-3).reduce((s, [, d]) => s + (d.sleep ?? 0), 0) / Math.max(1, dayEntries.slice(-3).length)

          return (
            <Card className="flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{tr('Progress Tracker')}</p>
                  <h2 className="font-serif text-2xl text-foreground">{tr('Before & After Comparison')}</h2>
                </div>
                <Link href="/profile?tab=readings" className="text-xs font-medium text-primary hover:underline">
                  {tr('Update Weight')}
                </Link>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {([
                  { id: 'weight_loss', label: 'Weight Loss' },
                  { id: 'weight_gain', label: 'Weight Gain' },
                  { id: 'wellness', label: 'Daily Wellness' },
                ] as const).map((g) => (
                  <Chip key={g.id} active={compareGoal === g.id} onClick={() => setCompareGoal(g.id)}>
                    {tr(g.label)}
                  </Chip>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl border border-border bg-secondary/30 p-3">
                  <p className="font-semibold uppercase text-muted-foreground">{tr('Before (Baseline)')}</p>
                  <p className="mt-1 font-serif text-lg text-foreground">
                    {compareGoal === 'wellness'
                      ? `${firstDay?.water ?? 0} ${tr('glasses')}`
                      : baselineW}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {compareGoal === 'wellness'
                      ? `${tr('Sleep')}: ${firstDay?.sleep ?? 0}h`
                      : tr('Starting weight')}
                  </p>
                </div>
                <div className="rounded-2xl border border-primary/30 bg-secondary/55 p-3">
                  <p className="font-semibold uppercase text-primary">{tr('After (Current)')}</p>
                  <p className="mt-1 font-serif text-lg text-primary">
                    {compareGoal === 'wellness'
                      ? `${avgWaterRecent.toFixed(1)} ${tr('glasses')}`
                      : currentW}
                  </p>
                  <p className="text-[11px] text-primary">
                    {compareGoal === 'wellness'
                      ? `${tr('Avg Sleep')}: ${avgSleepRecent.toFixed(1)}h`
                      : compareGoal === 'weight_loss'
                        ? tr('Track calorie & step goals in Diet')
                        : tr('Track protein & strength meals in Diet')}
                  </p>
                </div>
              </div>
            </Card>
          )
        })()}
      </section>

      {/* Human Body Vitals & Baseline */}
      {(() => {
        const hCm = parseFloat(String(data.profile.height || ''))
        const wKg = parseFloat(String(data.profile.weight || ''))
        const bmi = !Number.isNaN(hCm) && hCm > 40 && !Number.isNaN(wKg) && wKg > 10
          ? (wKg / Math.pow(hCm / 100, 2)).toFixed(1)
          : ''
        const hrNum = parseFloat(String(data.profile.heartRate || ''))
        const hrAlert = !Number.isNaN(hrNum) && (hrNum > 100 || hrNum < 50)
        const cards = [
          { label: tr('Heart Rate'), val: data.profile.heartRate ? `${data.profile.heartRate} bpm` : tr('Not set'), alert: hrAlert },
          { label: tr('Pulse Rate'), val: data.profile.pulseRate ? `${data.profile.pulseRate} bpm` : tr('Not set'), alert: false },
          { label: tr('Blood Pressure'), val: data.profile.bloodPressure || tr('Not set'), alert: false },
          { label: tr('Blood Glucose'), val: data.profile.bloodSugar ? `${data.profile.bloodSugar} mg/dL` : tr('Not set'), alert: false },
          { label: tr('SpO2 Oxygen'), val: data.profile.oxygenSaturation ? `${data.profile.oxygenSaturation}%` : tr('Not set'), alert: false },
          { label: tr('Body Temp'), val: data.profile.bodyTemperature ? `${data.profile.bodyTemperature}°F` : tr('Not set'), alert: false },
          { label: tr('BMI'), val: bmi || tr('Not set'), alert: false },
          { label: tr('Blood Group'), val: data.profile.bloodGroup || tr('Not set'), alert: false },
        ]
        return (
          <Card className={cn('flex flex-col gap-3', mobileHub !== 'vitals' && 'hidden lg:flex')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{tr('Body Baseline')}</p>
                <h2 className="font-serif text-2xl text-foreground">{tr('Heart Rate, Pulse & Human Body Vitals')}</h2>
              </div>
              <Link href="/profile" className="text-xs font-medium text-primary hover:underline">
                {tr('Update in Profile')} →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
              {cards.map((c) => (
                <div
                  key={c.label}
                  className={cn(
                    'rounded-2xl border px-3 py-2.5 text-xs',
                    c.alert ? 'border-destructive/40 bg-destructive/10' : 'border-border bg-secondary/35',
                  )}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{c.label}</p>
                  <p className={cn('mt-1 truncate font-semibold', c.alert ? 'text-destructive' : 'text-foreground')}>{c.val}</p>
                </div>
              ))}
            </div>
          </Card>
        )
      })()}

      {/* Health Reports, Charts & Emergency Support */}
      <section aria-labelledby="reports-h" className="grid gap-4 lg:grid-cols-3">
        {/* Pie / Donut Chart: Today's Wellness Balance */}
        <Card className={cn('relative overflow-hidden flex flex-col justify-between gap-4', mobileHub !== 'reports' && 'hidden lg:flex')}>
          <div className="pointer-events-none absolute -right-4 -bottom-4 opacity-[0.07]" aria-hidden="true">
            <PictogramBadge name="heart" size="lg" bare className="size-36 text-primary" />
          </div>
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{tr('Health Reports')}</p>
              <h2 id="reports-h" className="font-serif text-2xl text-foreground">{tr('Wellness Balance')}</h2>
            </div>
            <PieChart className="size-5 text-primary" />
          </div>
          {(() => {
            const day = data.days[today] ?? emptyDay()
            const waterPct = Math.min(100, Math.round((day.water / (data.profile.waterGoalGlasses || WATER_GOAL)) * 100))
            const sleepPct = Math.min(100, Math.round(((day.sleep ?? 0) / SLEEP_GOAL) * 100))
            const medPct = doses.length ? Math.round((taken / doses.length) * 100) : 100
            const actPct = Math.min(100, Math.round(((day.steps ?? 0) / STEP_GOAL) * 100))
            const items = [
              { label: tr('Hydration'), pct: waterPct, color: '#254c3b' },
              { label: tr('Sleep'), pct: sleepPct, color: '#4d7c66' },
              { label: tr('Medicines'), pct: medPct, color: '#d8a18a' },
              { label: tr('Activity'), pct: actPct, color: '#8ab09c' },
            ]
            const total = items.reduce((s, x) => s + Math.max(5, x.pct), 0)
            let acc = 0
            const r = 36
            const c = 2 * Math.PI * r
            return (
              <div className="relative z-10 flex items-center gap-5">
                <svg viewBox="0 0 100 100" className="size-28 shrink-0 -rotate-90" aria-label={tr('Wellness Balance Pie Chart')}>
                  {items.map((it) => {
                    const val = Math.max(5, it.pct)
                    const dash = (val / total) * c
                    const offset = -(acc / total) * c
                    acc += val
                    return (
                      <circle
                        key={it.label}
                        cx="50"
                        cy="50"
                        r={r}
                        fill="transparent"
                        stroke={it.color}
                        strokeWidth="14"
                        strokeDasharray={`${dash} ${c - dash}`}
                        strokeDashoffset={offset}
                      />
                    )
                  })}
                </svg>
                <ul className="flex flex-1 flex-col gap-1.5 text-xs">
                  {items.map((it) => (
                    <li key={it.label} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span className="size-2.5 rounded-full" style={{ backgroundColor: it.color }} />
                        {it.label}
                      </span>
                      <span className="font-semibold text-foreground">{it.pct}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })()}
        </Card>

        {/* 7-Day Bar Chart & Medical Reports Summary */}
        <Card className={cn('relative overflow-hidden flex flex-col justify-between gap-4', mobileHub !== 'reports' && 'hidden lg:flex')}>
          <div className="pointer-events-none absolute -right-4 -bottom-4 opacity-[0.07]" aria-hidden="true">
            <PictogramBadge name="hydration" size="lg" bare className="size-36 text-primary" />
          </div>
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{tr('7-Day Trend')}</p>
              <h2 className="font-serif text-2xl text-foreground">{tr('Hydration & Reports')}</h2>
            </div>
            <BarChart3 className="size-5 text-primary" />
          </div>
          {(() => {
            const entries: [string, ReturnType<typeof emptyDay>][] = Object.entries(data.days).slice(-7)
            const goal = data.profile.waterGoalGlasses || WATER_GOAL
            return (
              <div className="relative z-10 flex flex-col gap-3">
                <div className="flex h-24 items-end gap-2">
                  {(entries.length ? entries : [[today, emptyDay()] as [string, ReturnType<typeof emptyDay>]]).map(([dt, d]) => {
                    const h = Math.max(12, Math.min(100, Math.round((d.water / goal) * 100)))
                    return (
                      <div key={dt} className="flex flex-1 flex-col items-center gap-1">
                        <div className="w-full rounded-t-lg bg-primary/80 transition-all" style={{ height: `${h}%` }} title={`${dt}: ${d.water} glasses`} />
                        <span className="text-[10px] text-muted-foreground">{String(dt).slice(5)}</span>
                      </div>
                    )
                  })}
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-secondary/50 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">
                    {tr('Reports')}: <strong className="text-foreground">{(data.prescriptions || []).length}</strong> · {tr('Vitals')}: <strong className="text-foreground">{(data.healthReadings || []).length}</strong>
                  </span>
                  <Link href="/profile" className="font-medium text-primary hover:underline">
                    {tr('Manage')}
                  </Link>
                </div>
              </div>
            )
          })()}
        </Card>

        {/* Emergency Support + Profile Relation Contact */}
        <Card className={cn('relative overflow-hidden flex flex-col justify-between gap-4 border-destructive/20 bg-destructive/5', mobileHub !== 'today' && 'hidden lg:flex')}>
          <div className="pointer-events-none absolute -right-4 -bottom-4 opacity-[0.06]" aria-hidden="true">
            <PictogramBadge name="heart" size="lg" bare className="size-36 text-destructive" />
          </div>
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-destructive">{tr('Emergency Support')}</p>
              <h2 className="font-serif text-2xl text-foreground">{tr('Quick Help')}</h2>
            </div>
            <ShieldAlert className="size-5 text-destructive" />
          </div>
          <div className="relative z-10 flex flex-col gap-2.5">
            <a
              href="tel:112"
              className="flex items-center justify-between rounded-2xl border border-destructive/30 bg-card px-4 py-3 text-sm font-semibold text-destructive transition hover:bg-destructive/10"
            >
              <span className="flex items-center gap-2">
                <Phone className="size-4" /> {tr('National Emergency')}
              </span>
              <span>112</span>
            </a>
            {data.profile.emergencyContactPhone ? (
              <a
                href={`tel:${data.profile.emergencyContactPhone}`}
                className="flex items-center justify-between rounded-2xl border border-primary/30 bg-card px-4 py-3 text-sm font-semibold text-primary transition hover:bg-secondary/60"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Phone className="size-4 shrink-0" />
                  <span className="truncate">
                    {data.profile.emergencyContactName || tr('Family Contact')}
                    {data.profile.emergencyContactRelation ? ` (${data.profile.emergencyContactRelation})` : ''}
                  </span>
                </span>
                <span className="shrink-0">{data.profile.emergencyContactPhone}</span>
              </a>
            ) : (
              <Link
                href="/profile"
                className="flex items-center justify-between rounded-2xl border border-dashed border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary"
              >
                <span>{tr('Add a family/relation emergency number in Profile')}</span>
                <ArrowRight className="size-3.5 shrink-0" />
              </Link>
            )}
          </div>
        </Card>
      </section>

      {/* Trackers */}
      <section aria-labelledby="today-h" className={cn('flex min-w-0 flex-col gap-3 sm:gap-4', mobileHub !== 'today' && 'hidden lg:flex')}>
        <h2 id="today-h" className="font-serif text-xl text-primary sm:text-3xl">{t('dash.todayProgress')}</h2>
        <div className="no-scrollbar -mx-3 flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-3">
          <div className="w-[84vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none">
            <HydrationTracker />
          </div>
          <div className="w-[84vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none">
            <SleepCard />
          </div>
          <div className="w-[84vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none">
            <ActivityCard />
          </div>
        </div>
      </section>

      {/* Medicines + insights */}
      <section className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
        <Card className={cn('flex flex-col gap-4', mobileHub !== 'today' && 'hidden lg:flex')}>
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl text-primary">{t('dash.medReminders')}</h2>
            <span className="text-sm text-muted-foreground">{taken}/{doses.length}</span>
          </div>
          {doses.length === 0 ? (
            <div className="flex flex-col items-start gap-3 py-4">
              <p className="text-sm text-muted-foreground">{t('dash.noMeds')}</p>
              <Link href="/medicines" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Add a medicine</Link>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {doses.map((d) => (
                <li key={`${d.med.id}-${d.time}`} className={cn('flex items-center gap-3 rounded-2xl border p-3', d.status === 'taken' ? 'border-transparent bg-secondary/60' : d.status === 'due' ? 'border-accent bg-accent/10' : 'border-border')}>
                  <span className="w-16 shrink-0 text-xs font-medium text-muted-foreground">{formatTime(d.time)}</span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className={cn('truncate text-sm font-medium', d.status === 'taken' ? 'text-primary line-through decoration-primary/30' : 'text-foreground')}>{d.med.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{d.status === 'due' ? 'Overdue — take when you can' : d.med.dosage}</span>
                  </div>
                  {d.status === 'taken' ? (
                    <Btn variant="ghost" size="sm" onClick={() => setDose(d.med.id, d.time, null)} aria-label={`Undo ${d.med.name}`}>
                      <Check className="text-primary" /> <span className="sr-only sm:not-sr-only">{t('dash.taken')}</span>
                    </Btn>
                  ) : (
                    <Btn size="sm" variant={d.status === 'due' ? 'coral' : 'secondary'} onClick={async () => { await setDose(d.med.id, d.time, 'taken'); toast.success(`${d.med.name} logged · +5 pts`) }}>
                      {t('dash.markTaken')}
                    </Btn>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className={cn('flex flex-col gap-4 bg-secondary/50', mobileHub !== 'reports' && 'hidden lg:flex')}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-serif text-2xl text-primary">
              <Sparkles className="size-5" aria-hidden="true" /> {t('dash.insights')}
            </h2>
            <span className="rounded-full bg-card px-3 py-1 text-xs font-medium text-primary">
              {insightSource === 'gemini' ? 'Gemini AI' : 'Profile summary'}
            </span>
          </div>
          <ul className="flex flex-col gap-3">
            {insights.map((ins, i) => (
              <motion.li key={ins.title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} className="flex gap-4 rounded-2xl bg-card p-4">
                <PictogramBadge name={ins.icon} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-sm font-medium text-foreground">{insightSource === 'gemini' ? ins.title : tr(ins.title)}</p>
                  <p className="text-sm leading-relaxed text-muted-foreground">{insightSource === 'gemini' ? ins.body : tr(ins.body)}</p>
                  <Link href={ins.href} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
                    {tr('Explore')} <ArrowUpRight className="size-3" />
                  </Link>
                </div>
                <button type="button" onClick={() => setDismissed((d) => [...d, ins.title])} className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted" aria-label="Dismiss insight">
                  <X className="size-3.5" />
                </button>
              </motion.li>
            ))}
            {insights.length === 0 && <li className="text-sm text-muted-foreground">You’re all caught up.</li>}
          </ul>
        </Card>
      </section>

      {/* Upcoming appointments & Symptom awareness */}
      <section className={cn('grid gap-4 lg:grid-cols-2', mobileHub !== 'reports' && 'hidden lg:grid')}>
        <div className="flex flex-col gap-4">
          <div className="flex items-end justify-between">
            <h2 className="font-serif text-3xl text-primary">{t('dash.appointments')}</h2>
            <Link href="/doctors" className="text-sm font-medium text-primary underline-offset-4 hover:underline">{t('dash.viewAll')}</Link>
          </div>
          {upcomingAppointments.length === 0 ? (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <PictogramBadge name="doctor" size="sm" />
                <p className="text-sm text-muted-foreground">{t('dash.noAppointments')}</p>
              </div>
              <Link href="/doctors" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                Browse doctors <ArrowRight className="inline size-3.5" />
              </Link>
            </Card>
          ) : (
            <div className="grid gap-3">
              {upcomingAppointments.map((a) => (
                <Card key={a.id} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><Calendar className="size-3.5" /> {a.date} · {formatTime(a.time)}</span>
                    <span className="rounded-full bg-secondary px-2 py-0.5 font-medium text-primary capitalize">{a.status || 'requested'}</span>
                  </div>
                  <p className="font-medium text-foreground">{a.doctorName || a.doctorId}</p>
                  <p className="text-xs text-muted-foreground">{a.doctorSpecialty} · {a.mode}</p>
                </Card>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-end justify-between">
            <h2 className="font-serif text-3xl text-primary">{t('nav.symptoms')}</h2>
            <Link href="/symptoms" className="text-sm font-medium text-primary underline-offset-4 hover:underline">{t('dash.viewAll')}</Link>
          </div>
          {data.symptomAssessments?.length ? (
            <Card className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Latest check · {new Date(data.symptomAssessments[0].createdAt).toLocaleDateString('en-IN')}</span>
                <span className="rounded-full bg-secondary px-2.5 py-0.5 font-medium text-primary capitalize">
                  {data.symptomAssessments[0].severity}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-foreground line-clamp-2">
                {data.symptomAssessments[0].report.summary}
              </p>
              <div className="flex gap-3 text-xs font-medium">
                <Link href="/symptoms" className="text-primary underline-offset-4 hover:underline">New body-map check</Link>
                <Link href={`/assistant?assessmentId=${data.symptomAssessments[0].id}`} className="text-primary underline-offset-4 hover:underline">
                  Discuss with AI
                </Link>
              </div>
            </Card>
          ) : (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <PictogramBadge name="heart" size="sm" />
                <p className="text-sm text-muted-foreground">Tap regions on the interactive body map for guided symptom awareness.</p>
              </div>
              <Link href="/symptoms" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                Start check <ArrowRight className="inline size-3.5" />
              </Link>
            </Card>
          )}
        </div>
      </section>

      {/* Trends + challenges */}
      <section className={cn('grid gap-4 lg:grid-cols-[1.3fr_1fr]', mobileHub !== 'vitals' && 'hidden lg:grid')}>
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-2xl text-primary">{t('dash.trends')}</h2>
            <Tabs tabs={[{ id: 'steps', label: t('dash.activity') }, { id: 'water', label: t('dash.hydration') }, { id: 'sleep', label: t('dash.sleep') }]} value={trend} onChange={setTrend} />
          </div>
          <WeeklyChart metric={trend} />
        </Card>
        <Card className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl text-primary">{t('dash.challenges')}</h2>
            <span className="text-sm text-muted-foreground">{done.length}/{CHALLENGES.length}</span>
          </div>
          <ChallengesList />
        </Card>
      </section>

      {/* Achievements */}
      <section className={cn('flex min-w-0 flex-col gap-4', mobileHub !== 'vitals' && 'hidden lg:flex')}>
        <div className="flex items-end justify-between">
          <h2 className="font-serif text-3xl text-primary">{t('dash.achievements')}</h2>
          <Link href="/journey" className="text-sm font-medium text-primary underline-offset-4 hover:underline">{t('dash.viewAll')}</Link>
        </div>
        <div className="no-scrollbar -mx-3 flex min-w-0 gap-3 overflow-x-auto px-3 sm:-mx-5 sm:px-5 md:mx-0 md:grid md:grid-cols-5 md:px-0">
          {BADGES.map((b) => {
            const p = progress[b.id]
            const unlocked = p.value >= p.target
            return (
              <div key={b.id} className={cn('flex w-40 shrink-0 flex-col items-center gap-3 rounded-3xl border p-5 text-center md:w-auto', unlocked ? 'border-primary/20 bg-card' : 'border-dashed border-border bg-transparent')}>
                <ProgressRing value={p.value / p.target} size={72} stroke={5} color={unlocked ? 'var(--primary)' : 'var(--coral)'} label={b.title}>
                  <PictogramBadge name={b.icon as PictogramName} size="sm" bare className={unlocked ? 'text-primary' : 'text-muted-foreground'} />
                </ProgressRing>
                <div>
                  <p className={cn('text-sm font-medium', unlocked ? 'text-primary' : 'text-foreground')}>{tr(b.title)}</p>
                  <p className="text-xs text-muted-foreground">{unlocked ? tr('Unlocked') : `${Math.min(p.value, p.target)} / ${p.target}`}</p>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Modules */}
      <section className={cn('flex flex-col gap-3 sm:gap-4', mobileHub !== 'today' && 'hidden lg:flex')}>
        <h2 className="font-serif text-xl text-primary sm:text-3xl">{t('dash.quickAccess')}</h2>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
          {MODULES.map((m) => (
            <Link key={m.id} href={m.href} className="group relative overflow-hidden flex flex-col items-start gap-2.5 rounded-2xl border border-border bg-card p-3.5 transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_20px_40px_-28px_rgba(37,76,59,0.5)] sm:flex-row sm:items-center sm:gap-4 sm:rounded-3xl sm:p-5">
              <div className="pointer-events-none absolute -right-3 -bottom-3 opacity-[0.06] transition group-hover:opacity-[0.11]" aria-hidden="true">
                <PictogramBadge name={m.icon} size="lg" bare className="size-20 text-primary sm:size-24" />
              </div>
              <PictogramBadge name={m.icon} size="sm" className="relative z-10 sm:size-12" />
              <div className="relative z-10 flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-semibold text-foreground sm:text-base sm:font-medium">{t(m.label)}</span>
                <span className="line-clamp-2 text-xs leading-snug text-muted-foreground sm:text-sm">{t(m.desc)}</span>
              </div>
              <ArrowUpRight className="relative z-10 hidden size-4 shrink-0 text-muted-foreground transition group-hover:text-primary sm:block" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <Modal open={rewardOpen} onClose={() => setRewardOpen(false)} title={tr('Congratulations on Your Progress!')}>
        <div className="flex flex-col items-center gap-4 py-2 text-center">
          <div className="flex size-16 items-center justify-center rounded-full bg-secondary text-primary shadow-sm">
            <Trophy className="size-8" />
          </div>
          <div>
            <p className="font-serif text-2xl text-primary">
              {tr('Level')} {level} · {points} {tr('Wellness Points')}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {streak > 0
                ? tr(`Amazing dedication! You are on a ${streak}-day consistency streak with ${unlockedCount} badges unlocked. Keep taking small, healthy steps every day!`)
                : tr('Great start! Log your water, meals, sleep, or medicines daily to grow your streak and unlock rewards.')}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {BADGES.map((b) => {
              const pr = progress[b.id]
              const unlocked = pr.value >= pr.target
              return (
                <span
                  key={b.id}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium',
                    unlocked ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground',
                  )}
                >
                  <Sparkles className="size-3" /> {tr(b.title)}
                </span>
              )
            })}
          </div>
          <Btn type="button" onClick={() => setRewardOpen(false)}>
            {tr('Keep Going!')}
          </Btn>
        </div>
      </Modal>
    </div>
  )
}
