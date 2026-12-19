'use client'

import Image from 'next/image'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Check, EyeOff, KeyRound, ShieldCheck, Sparkles } from 'lucide-react'
import { Logo } from '@/components/healix/logo'
import { Pictogram, PictogramBadge } from '@/components/healix/pictograms'
import { ProgressRing } from '@/components/healix/progress-ring'
import { Eyebrow, btnClass } from '@/components/healix/ui'
import { MODULES } from '@/lib/demo-data'
import { BADGES } from '@/lib/health'
import { useApp } from '@/lib/store'

const reveal = {
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] as const },
}

export function ModulesPreview() {
  const { t } = useApp()
  return (
    <section id="modules" className="scroll-mt-24 border-t border-border bg-card">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <motion.div {...reveal} className="flex flex-col gap-5 lg:sticky lg:top-32 lg:self-start">
          <Eyebrow>{t('nav.modules')}</Eyebrow>
          <h2 className="text-display text-4xl text-balance text-primary md:text-5xl">{t('landing.modulesTitle')}</h2>
          <p className="max-w-md leading-relaxed text-muted-foreground">{t('landing.modulesBody')}</p>
          <Link href="/signup" className={`${btnClass('primary', 'lg')} mt-2 w-fit`}>
            {t('nav.getStarted')} <ArrowRight />
          </Link>
        </motion.div>
        <ul className="flex flex-col">
          {MODULES.map((m, i) => (
            <motion.li key={m.id} {...reveal} transition={{ ...reveal.transition, delay: i * 0.05 }}>
              <Link
                href={m.href}
                className="group flex items-center gap-5 border-b border-border py-6 transition first:border-t md:gap-8 md:py-8"
              >
                <PictogramBadge
                  name={m.icon}
                  size="lg"
                  className="transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h3 className="font-serif text-2xl text-primary md:text-3xl">{t(m.label)}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground md:text-base">{t(m.desc)}</p>
                </div>
                <ArrowUpRight className="size-6 shrink-0 text-muted-foreground transition group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-primary" />
              </Link>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export function AiShowcase() {
  const { t } = useApp()
  const chat = [
    { role: 'user', text: 'I keep waking up at 3 AM. Is something wrong?' },
    {
      role: 'ai',
      text: 'You logged late screens on 4 of the last 7 nights, and your dinner has moved past 10 PM. Let’s try an earlier, lighter dinner and a 10:30 wind-down for one week. If waking continues, I can help you book a sleep specialist.',
    },
  ]
  return (
    <section id="assistant" className="scroll-mt-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-2 lg:gap-20">
        <motion.div {...reveal} className="relative order-2 lg:order-1">
          <div className="rounded-[2.5rem] bg-secondary p-5 md:p-8">
            <div className="flex flex-col gap-4 rounded-3xl bg-card p-5 md:p-6">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div className="flex items-center gap-3">
                  <PictogramBadge name="assistant" size="sm" tone="forest" />
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold text-foreground">Healix Assistant</span>
                    <span className="text-xs text-muted-foreground">Knows your routine · English / हिन्दी</span>
                  </div>
                </div>
                <Sparkles className="size-4 text-accent" aria-hidden="true" />
              </div>
              {chat.map((m, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.3 + i * 0.5, duration: 0.6 }}
                  className={
                    m.role === 'user'
                      ? 'ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-3 text-sm leading-relaxed text-primary-foreground'
                      : 'max-w-[90%] rounded-2xl rounded-bl-md bg-muted px-4 py-3 text-sm leading-relaxed text-foreground'
                  }
                >
                  {m.text}
                </motion.div>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                {['Plan my week', 'Book a specialist', 'Explain in Hindi'].map((s) => (
                  <span key={s} className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="absolute -right-2 -top-6 hidden rounded-2xl border border-border bg-card px-4 py-3 shadow-[0_20px_50px_-30px_rgba(37,76,59,0.5)] md:block">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Pictogram name="brain" className="size-5 text-primary" /> Sleep pattern detected
            </div>
          </div>
        </motion.div>
        <motion.div {...reveal} className="order-1 flex flex-col gap-5 lg:order-2">
          <Eyebrow>{t('nav.assistant')}</Eyebrow>
          <h2 className="text-display text-4xl text-balance text-primary md:text-5xl">{t('landing.aiTitle')}</h2>
          <p className="max-w-lg leading-relaxed text-muted-foreground">{t('landing.aiBody')}</p>
          <ul className="flex flex-col gap-3 pt-2">
            {['Understands reports you upload', 'Answers in English, Hindi or Hinglish', 'Knows when to escalate to a doctor or emergency'].map(
              (f) => (
                <li key={f} className="flex items-center gap-3 text-foreground">
                  <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-primary">
                    <Check className="size-3.5" />
                  </span>
                  {f}
                </li>
              ),
            )}
          </ul>
        </motion.div>
      </div>
    </section>
  )
}

export function GamificationPreview() {
  const { t } = useApp()
  const rings = [
    { label: 'Hydration', value: 0.75, color: 'var(--primary)' },
    { label: 'Movement', value: 0.55, color: 'var(--coral)' },
    { label: 'Rest', value: 0.9, color: 'var(--chart-3)' },
  ]
  return (
    <section id="journey" className="scroll-mt-24 bg-primary text-primary-foreground">
      <div className="mx-auto flex max-w-7xl flex-col gap-14 px-5 py-20 md:px-8 md:py-28">
        <motion.div {...reveal} className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="flex max-w-2xl flex-col gap-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary/80">{t('nav.journey')}</p>
            <h2 className="text-display text-4xl text-balance md:text-6xl">{t('landing.gameTitle')}</h2>
          </div>
          <p className="max-w-sm leading-relaxed text-primary-foreground/75">{t('landing.gameBody')}</p>
        </motion.div>

        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <motion.div {...reveal} className="flex flex-wrap items-center justify-around gap-8 rounded-[2rem] bg-primary-foreground/5 p-8 ring-1 ring-primary-foreground/10">
            {rings.map((r) => (
              <div key={r.label} className="flex flex-col items-center gap-3">
                <ProgressRing value={r.value} size={128} stroke={9} color={r.color} track="rgba(250,249,246,0.12)" label={`${r.label} ${Math.round(r.value * 100)}%`}>
                  <span className="font-serif text-3xl">{Math.round(r.value * 100)}</span>
                  <span className="text-[11px] uppercase tracking-wider opacity-70">percent</span>
                </ProgressRing>
                <span className="text-sm text-primary-foreground/80">{r.label}</span>
              </div>
            ))}
          </motion.div>
          <motion.ul {...reveal} className="grid grid-cols-2 gap-3">
            {BADGES.slice(0, 4).map((b, i) => (
              <li key={b.id} className="flex flex-col gap-3 rounded-3xl bg-primary-foreground/5 p-5 ring-1 ring-primary-foreground/10">
                <span className={`flex size-11 items-center justify-center rounded-full ${i < 2 ? 'bg-accent text-accent-foreground' : 'bg-primary-foreground/10 text-primary-foreground/70'}`}>
                  <Pictogram name={b.icon} className="size-6" />
                </span>
                <span className="font-serif text-lg leading-tight">{b.title}</span>
                <span className="text-xs leading-relaxed text-primary-foreground/65">{b.detail}</span>
              </li>
            ))}
          </motion.ul>
        </div>
      </div>
    </section>
  )
}

export function TrustSection() {
  const { t } = useApp()
  const items = [
    { icon: ShieldCheck, title: 'Encrypted by default', body: 'Your records are protected in transit and at rest.' },
    { icon: KeyRound, title: 'You hold the keys', body: 'Share a report with a doctor for 24 hours — then it’s gone.' },
    { icon: EyeOff, title: 'Never sold, never shown', body: 'No advertising. No data brokers. Ever.' },
  ]
  return (
    <section id="privacy" className="scroll-mt-24">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[1fr_1.1fr] lg:gap-20">
        <motion.div {...reveal} className="relative aspect-[5/4] overflow-hidden rounded-3xl bg-secondary/40 md:rounded-[2.5rem]">
          <Image src="/images/privacy.png" alt="A closed journal and stethoscope resting on a sunlit table" fill sizes="(min-width:1024px) 45vw, 90vw" className="object-contain lg:object-cover" />
        </motion.div>
        <motion.div {...reveal} className="flex flex-col gap-6">
          <Eyebrow>{t('nav.privacy')}</Eyebrow>
          <h2 className="text-display text-4xl text-balance text-primary md:text-5xl">{t('landing.trustTitle')}</h2>
          <p className="max-w-lg leading-relaxed text-muted-foreground">{t('landing.trustBody')}</p>
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {items.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-4 py-5">
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="flex flex-col gap-1">
                  <span className="font-medium text-foreground">{title}</span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{body}</span>
                </div>
              </li>
            ))}
          </ul>
        </motion.div>
      </div>
    </section>
  )
}

export function FinalCta() {
  const { t } = useApp()
  return (
    <section className="px-5 pb-20 md:px-8">
      <motion.div
        {...reveal}
        className="mx-auto flex max-w-7xl flex-col items-center gap-6 rounded-[2.5rem] bg-secondary px-6 py-16 text-center md:py-24"
      >
        <div className="flex -space-x-3" aria-hidden="true">
          {(['heart', 'hydration', 'nutrition', 'medicine', 'activity'] as const).map((n) => (
            <PictogramBadge key={n} name={n} size="sm" tone="white" />
          ))}
        </div>
        <h2 className="text-display max-w-3xl text-4xl text-balance text-primary md:text-6xl">{t('landing.cta')}</h2>
        <p className="max-w-md leading-relaxed text-muted-foreground">{t('landing.ctaBody')}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/signup" className={btnClass('primary', 'lg')}>
            {t('nav.getStarted')} <ArrowRight />
          </Link>
          <Link href="/login" className={btnClass('outline', 'lg')}>
            {t('nav.login')}
          </Link>
        </div>
      </motion.div>
    </section>
  )
}

export function Footer() {
  const { t } = useApp()
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr_1fr] md:px-8">
        <div className="flex flex-col gap-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">{t('landing.subtitle')}</p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            Healix provides health information and organisation tools. It does not replace professional medical advice. In an
            emergency, call 112.
          </p>
        </div>
        <nav aria-label="Modules" className="flex flex-col gap-3">
          <span className="text-sm font-semibold text-foreground">{t('nav.modules')}</span>
          {MODULES.map((m) => (
            <Link key={m.id} href={m.href} className="text-sm text-muted-foreground hover:text-primary">
              {t(m.label)}
            </Link>
          ))}
        </nav>
        <nav aria-label="Company" className="flex flex-col gap-3">
          <span className="text-sm font-semibold text-foreground">Healix</span>
          <a href="#privacy" className="text-sm text-muted-foreground hover:text-primary">{t('nav.privacy')}</a>
          <Link href="/journey" className="text-sm text-muted-foreground hover:text-primary">{t('nav.journey')}</Link>
          <Link href="/login" className="text-sm text-muted-foreground hover:text-primary">{t('nav.login')}</Link>
          <Link href="/signup" className="text-sm text-muted-foreground hover:text-primary">{t('nav.getStarted')}</Link>
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-7xl px-5 py-6 text-xs text-muted-foreground md:px-8">
          © {new Date().getFullYear()} Healix Health. {t('landing.footerTag')}
        </p>
      </div>
    </footer>
  )
}
