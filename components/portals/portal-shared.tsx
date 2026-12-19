'use client'

import Link from 'next/link'
import { ArrowLeftRight } from 'lucide-react'
import { LanguageSwitcher } from '@/components/healix/language-switcher'
import { Logo } from '@/components/healix/logo'
import { cn } from '@/lib/utils'

export function PortalTopBar({
  activePortal,
  rightSlot,
}: {
  activePortal: 'selector' | 'doctor' | 'admin'
  rightSlot?: React.ReactNode
}) {
  return (
    <header className="safe-area-pt sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-5 md:h-20 md:px-8">
        <div className="flex items-center gap-3">
          <Logo href="/portals" />
          <span className="hidden rounded-full bg-secondary px-3 py-1 text-[11px] font-medium text-primary sm:inline-flex">
            {activePortal === 'doctor'
              ? 'Doctor Portal'
              : activePortal === 'admin'
                ? 'Admin Portal'
                : 'Healix Portals'}
          </span>
        </div>

        <nav aria-label="Portal Switcher" className="hidden items-center gap-1 rounded-full bg-muted p-1 md:flex">
          <Link
            href="/portals"
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-medium transition',
              activePortal === 'selector'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            All Portals
          </Link>
          <Link
            href="/dashboard"
            className="rounded-full px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
          >
            Patient
          </Link>
          <Link
            href="/doctor-portal"
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-medium transition',
              activePortal === 'doctor'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Doctor
          </Link>
          <Link
            href="/admin-portal"
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-medium transition',
              activePortal === 'admin'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Admin
          </Link>
        </nav>

        <div className="flex items-center gap-2.5">
          <div className="hidden sm:block">
            <LanguageSwitcher />
          </div>
          <Link
            href="/portals"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition hover:border-primary/40 md:hidden"
          >
            <ArrowLeftRight className="size-3.5" /> Portals
          </Link>
          {rightSlot}
        </div>
      </div>
    </header>
  )
}
