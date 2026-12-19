'use client'

import Image from 'next/image'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { PictogramBadge } from '@/components/healix/pictograms'
import { ProgressRing } from '@/components/healix/progress-ring'
import { btnClass } from '@/components/healix/ui'
import { HEALTH_PICTOGRAMS } from '@/lib/demo-data'
import { useApp } from '@/lib/store'

/* Positions (in % of the arch container) for the orbiting pictograms on large screens. */
const ORBIT = [
  { top: '6%', left: '-6%' },
  { top: '24%', left: '-11%' },
  { top: '46%', left: '-8%' },
  { top: '68%', left: '-3%' },
  { top: '12%', right: '-7%' },
  { top: '38%', right: '-10%' },
  { top: '62%', right: '-6%' },
]

const ease = [0.22, 1, 0.36, 1] as const

export function Hero() {
  const { t } = useApp()
  const words = t('landing.title').split(' ')

  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 pb-16 pt-8 sm:px-5 sm:pt-10 md:px-8 md:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-20 lg:pb-24">
        <div className="flex flex-col justify-center gap-8">
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease }}
            className="inline-flex w-fit items-center gap-2 rounded-full bg-secondary px-4 py-1.5 text-sm font-medium text-primary"
          >
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            {t('landing.eyebrow')}
          </motion.p>

          <h1 className="text-display text-4xl text-balance text-primary sm:text-6xl lg:text-7xl xl:text-[5.5rem]">
            {words.map((w, i) => (
              <motion.span
                key={`${w}-${i}`}
                className="inline-block pr-[0.25em]"
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.1 + i * 0.07, ease }}
              >
                {i === words.length - 1 ? <em className="text-accent-foreground/80 italic">{w}</em> : w}
              </motion.span>
            ))}
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.5, ease }}
            className="max-w-md text-lg leading-relaxed text-pretty text-muted-foreground"
          >
            {t('landing.subtitle')}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.62, ease }}
            className="flex flex-wrap gap-3"
          >
            <Link href="/signup" className={btnClass('primary', 'lg')}>
              {t('nav.getStarted')} <ArrowRight />
            </Link>
            <a href="#modules" className={btnClass('outline', 'lg')}>
              {t('landing.explore')}
            </a>
            <Link href="/portals" className={btnClass('ghost', 'lg')}>
              Patient · Doctor · Admin Portals <ArrowUpRight />
            </Link>
          </motion.div>

          {/* Mobile / tablet pictogram row */}
          <div className="flex flex-col gap-3 lg:hidden">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">{t('landing.pictoHint')}</p>
            <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5">
              {HEALTH_PICTOGRAMS.map((p) => (
                <Link
                  key={p.icon}
                  href={p.href}
                  className="flex shrink-0 flex-col items-center gap-2 rounded-2xl border border-border bg-card px-3 py-3 text-center"
                >
                  <PictogramBadge name={p.icon} size="sm" />
                  <span className="w-20 text-xs leading-tight text-foreground">{p.label}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1, delay: 0.2, ease }}
          className="relative mx-auto w-full max-w-md lg:max-w-none"
        >
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-secondary sm:aspect-[4/5] lg:rounded-t-[999px] lg:rounded-b-[2.5rem]">
            <Image
              src="/images/hero.png"
              alt="A woman sitting by a sunlit window holding a glass of water"
              fill
              priority
              sizes="(min-width: 1024px) 45vw, 90vw"
              className="object-contain lg:object-cover lg:object-top"
            />
          </div>

          {/* Floating live-wellness card */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.9, ease }}
            className="mt-3 flex items-center gap-3.5 rounded-3xl border border-border bg-card p-3.5 shadow-[0_20px_60px_-30px_rgba(37,76,59,0.45)] lg:mt-0 lg:absolute lg:-bottom-6 lg:left-8 lg:gap-4 lg:p-4 lg:pr-6"
          >
            <ProgressRing value={0.72} size={64} stroke={6} label="Daily wellness 72%">
              <span className="text-sm font-semibold text-primary">72%</span>
            </ProgressRing>
            <div className="flex flex-col">
              <span className="text-xs text-muted-foreground">{t('dash.todayProgress')}</span>
              <span className="font-serif text-xl text-primary">{t('landing.calmStreak')}</span>
            </div>
          </motion.div>

          {/* Desktop orbiting pictograms */}
          <ul className="hidden lg:block" aria-label={t('landing.pictoHint')}>
            {HEALTH_PICTOGRAMS.map((p, i) => (
              <motion.li
                key={p.icon}
                className="absolute"
                style={ORBIT[i]}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.6, delay: 0.8 + i * 0.08, ease }}
              >
                <Link
                  href={p.href}
                  className="group relative flex items-center"
                  style={{ animationDelay: `${i * 0.7}s` }}
                >
                  <span className="animate-float rounded-full bg-card p-1.5 shadow-[0_12px_30px_-16px_rgba(37,76,59,0.5)] ring-1 ring-border transition group-hover:ring-primary group-focus-visible:ring-2 group-focus-visible:ring-primary">
                    <PictogramBadge name={p.icon} size="md" animate />
                  </span>
                  <span
                    className={`pointer-events-none absolute top-1/2 flex -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 py-1 text-xs text-primary-foreground opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 ${'right' in ORBIT[i] ? 'right-full mr-2' : 'left-full ml-2'}`}
                  >
                    {p.label} <ArrowUpRight className="size-3" />
                  </span>
                </Link>
              </motion.li>
            ))}
          </ul>
        </motion.div>
      </div>
    </section>
  )
}
