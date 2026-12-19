'use client'

import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import { useState } from 'react'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Logo } from '@/components/healix/logo'
import { btnClass } from '@/components/healix/ui'
import { useApp } from '@/lib/store'

export function LandingHeader() {
  const { t, session } = useApp()
  const [open, setOpen] = useState(false)
  const links = [
    { href: '#modules', label: t('nav.modules') },
    { href: '#assistant', label: t('nav.assistant') },
    { href: '#journey', label: t('nav.journey') },
    { href: '#privacy', label: t('nav.privacy') },
  ]
  return (
    <header className="safe-area-pt sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-5 md:h-20 md:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-8 lg:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="text-sm text-muted-foreground transition hover:text-primary">
              {l.label}
            </a>
          ))}
          <Link href="/portals" className="text-sm font-medium text-primary transition hover:opacity-80">
            Portals
          </Link>
        </nav>
        <div className="hidden items-center gap-3 md:flex">
          <LanguageSwitcher />
          {session ? (
            <Link href="/dashboard" className={btnClass('primary')}>
              {t('nav.dashboard')}
            </Link>
          ) : (
            <>
              <Link href="/login" className={btnClass('ghost')}>
                {t('nav.login')}
              </Link>
              <Link href="/signup" className={btnClass('primary')}>
                {t('nav.getStarted')}
              </Link>
            </>
          )}
        </div>
        <button
          type="button"
          className="flex size-10 cursor-pointer items-center justify-center rounded-full border border-border bg-card md:hidden"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="mobile-menu"
          aria-label={open ? 'Close menu' : 'Open menu'}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {open && (
        <div id="mobile-menu" className="border-t border-border bg-background px-5 pb-6 pt-4 md:hidden">
          <nav aria-label="Mobile" className="flex flex-col">
            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="border-b border-border py-3 font-serif text-xl text-primary"
              >
                {l.label}
              </a>
            ))}
          </nav>
          <div className="mt-5 flex flex-col gap-3">
            <LanguageSwitcher />
            <Link href="/portals" onClick={() => setOpen(false)} className={btnClass('outline', 'lg')}>
              Portals (Patient · Doctor · Admin)
            </Link>
            <Link href={session ? '/dashboard' : '/signup'} className={btnClass('primary', 'lg')}>
              {session ? t('nav.dashboard') : t('nav.getStarted')}
            </Link>
            {!session && (
              <Link href="/login" className={btnClass('outline', 'lg')}>
                {t('nav.login')}
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  )
}
