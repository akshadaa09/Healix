'use client'

import { Languages } from 'lucide-react'
import { LANGUAGES, type Lang } from '@/lib/i18n'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

export function LanguageSwitcher({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { lang, setLang, t } = useApp()
  return (
    <label className={cn('relative inline-flex max-w-full items-center', className)}>
      <span className="sr-only">{t('common.language')}</span>
      <Languages className="pointer-events-none absolute left-2.5 size-4 text-primary sm:left-3" aria-hidden="true" />
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        className={cn(
          'h-9 max-w-full cursor-pointer appearance-none truncate rounded-full border border-border bg-card text-sm font-medium text-foreground outline-none transition hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/40',
          compact ? 'max-w-[116px] pl-8 pr-3 text-xs sm:max-w-none sm:pl-9 sm:pr-4 sm:text-sm' : 'pl-9 pr-4',
        )}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.native} ({l.label})
          </option>
        ))}
      </select>
    </label>
  )
}
