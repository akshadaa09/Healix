'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowRight, HeartPulse, Pill, ShieldCheck, Stethoscope } from 'lucide-react'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Logo } from '@/components/healix/logo'
import { btnClass } from '@/components/healix/ui'
import { isNativeMobile } from '@/lib/api'
import { useApp } from '@/lib/store'

export function NativeHomeGate({ children }: { children: React.ReactNode }) {
  const { hydrated, session, data, t, tr } = useApp()
  const router = useRouter()
  const [native, setNative] = useState(false)

  useEffect(() => {
    setNative(isNativeMobile())
  }, [])

  useEffect(() => {
    if (!native || !hydrated) return
    if (session && data) {
      router.replace(data.onboarded ? '/dashboard' : '/onboarding')
    }
  }, [native, hydrated, session, data, router])

  if (!native) {
    return <>{children}</>
  }

  return (
    <div className="safe-area-pt safe-area-pb flex min-h-dvh flex-col justify-between bg-background px-5 py-5">
      <header className="flex items-center justify-between gap-2">
        <Logo />
        <LanguageSwitcher compact />
      </header>

      <main className="mx-auto my-auto flex w-full max-w-md flex-col gap-5 py-4">
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-3xl border border-border bg-secondary/40">
          <Image
            src="/images/hero.png"
            alt="Calm everyday healthcare with HEALIX"
            fill
            priority
            sizes="(max-width: 768px) 92vw, 440px"
            className="object-contain p-1"
          />
        </div>

        <div className="flex flex-col gap-2 text-center">
          <span className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            {t('landing.eyebrow')}
          </span>
          <h1 className="text-display text-3xl text-balance text-primary">{t('landing.title')}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">{t('landing.subtitle')}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-left">
          {[
            { icon: HeartPulse, label: tr('Symptom Check') },
            { icon: Pill, label: tr('Medicine Alarms') },
            { icon: Stethoscope, label: tr('Nearby Doctors') },
            { icon: ShieldCheck, label: tr('Health Records') },
          ].map(({ icon: Icon, label }) => (
            <div key={label} className="flex items-center gap-2.5 rounded-2xl border border-border bg-card px-3 py-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                <Icon className="size-4" />
              </span>
              <span className="text-xs font-medium text-foreground">{label}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <Link href="/signup" className={`${btnClass('primary', 'lg')} w-full`}>
            {t('nav.getStarted')} <ArrowRight />
          </Link>
          <Link href="/login" className={`${btnClass('outline', 'lg')} w-full`}>
            {t('nav.login')}
          </Link>
          <Link href="/portals" className="py-1 text-center text-xs font-medium text-primary hover:underline">
            {tr('Patient · Doctor · Admin Portals')}
          </Link>
        </div>
      </main>

      <footer className="text-center text-[11px] text-muted-foreground">
        {tr('Emergency helpline: 112 · HEALIX Health Companion')}
      </footer>
    </div>
  )
}
