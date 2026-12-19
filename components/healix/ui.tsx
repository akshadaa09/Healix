'use client'

import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('min-w-0 max-w-full rounded-2xl border border-border bg-card p-3.5 sm:rounded-3xl sm:p-5 md:p-6', className)} {...props}>
      {children}
    </div>
  )
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('text-[11px] font-semibold uppercase tracking-[0.16em] text-primary/75 sm:text-xs sm:tracking-[0.18em]', className)}>{children}</p>
}

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <header className="flex w-full min-w-0 flex-col gap-2.5 sm:gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex w-full max-w-2xl min-w-0 flex-col gap-1 sm:gap-2">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className="text-display break-words text-2xl text-balance text-primary sm:text-4xl md:text-5xl">{title}</h1>
        {description && <p className="text-xs leading-relaxed text-pretty break-words text-muted-foreground sm:text-base">{description}</p>}
      </div>
      {action ? <div className="flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto md:justify-end">{action}</div> : null}
    </header>
  )
}

export function CollapsibleCard({
  title,
  subtitle,
  badge,
  icon,
  defaultOpen = true,
  mobileCollapsed = false,
  className,
  children,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  badge?: React.ReactNode
  icon?: React.ReactNode
  defaultOpen?: boolean
  mobileCollapsed?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [isDesktop, setIsDesktop] = useState(false)

  useEffect(() => {
    if (!mobileCollapsed || typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => {
      setIsDesktop(mq.matches)
      if (mq.matches) setOpen(true)
    }
    setOpen(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [mobileCollapsed])

  const effectiveOpen = mobileCollapsed && isDesktop ? true : open

  return (
    <Card className={cn('flex flex-col gap-3', className)}>
      <button
        type="button"
        onClick={() => {
          if (mobileCollapsed && isDesktop) return
          setOpen((v) => !v)
        }}
        aria-expanded={effectiveOpen}
        className={cn(
          'flex w-full items-center justify-between gap-2 text-left outline-none',
          mobileCollapsed && isDesktop ? 'cursor-default' : 'cursor-pointer',
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {icon}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-lg text-primary sm:text-2xl">{title}</span>
              {badge}
            </div>
            {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-muted/70 text-foreground transition-transform', mobileCollapsed && 'lg:hidden', effectiveOpen && 'rotate-180')}>
          <ChevronDown className="size-4" />
        </span>
      </button>
      {effectiveOpen && <div className="flex flex-col gap-3 pt-1">{children}</div>}
    </Card>
  )
}

export function DemoTag({ className, label = 'Demo data' }: { className?: string; label?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-dashed border-accent bg-card px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-accent-foreground',
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
      {label}
    </span>
  )
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'coral'
  size?: 'sm' | 'md' | 'lg'
}

export function btnClass(variant: BtnProps['variant'] = 'primary', size: BtnProps['size'] = 'md') {
  return cn(
    'inline-flex max-w-full items-center justify-center gap-2 rounded-full font-medium whitespace-normal text-center transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer',
    {
      primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
      secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/70',
      ghost: 'text-foreground hover:bg-muted',
      outline: 'border border-border bg-card text-foreground hover:border-primary/40',
      coral: 'bg-accent text-accent-foreground hover:bg-accent/85',
    }[variant],
    { sm: 'min-h-8 px-3.5 py-1 text-sm', md: 'min-h-10 px-5 py-1.5 text-sm', lg: 'min-h-12 px-7 py-2 text-base' }[size],
  )
}

export function Btn({ variant, size, className, ...props }: BtnProps) {
  return <button type="button" className={cn(btnClass(variant, size), className)} {...props} />
}

export const inputClass =
  'h-11 w-full rounded-xl border border-input bg-card px-4 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/20 aria-[invalid=true]:border-destructive'

export function Field({
  label,
  hint,
  error,
  children,
  optional,
  htmlFor,
}: {
  label: string
  hint?: string
  error?: string
  optional?: string
  htmlFor?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="flex flex-wrap items-center justify-between gap-1 text-sm font-medium text-foreground">
        {label}
        {optional && <span className="text-xs font-normal text-muted-foreground">{optional}</span>}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export function Chip({
  active,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'inline-flex h-9 max-w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium whitespace-nowrap transition sm:px-4 sm:text-sm',
        active
          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
          : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-secondary/35',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div role="tablist" className={cn('flex w-full max-w-full flex-wrap gap-1 rounded-2xl bg-muted p-1 sm:w-fit sm:rounded-full', className)}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            'relative h-9 max-w-full shrink-0 cursor-pointer rounded-full px-3.5 text-center text-xs font-medium whitespace-nowrap transition sm:px-4 sm:text-sm',
            value === tab.id ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {value === tab.id && (
            <motion.span layoutId={`tab-${tabs.map((t) => t.id).join('')}`} className="absolute inset-0 rounded-full bg-primary" />
          )}
          <span className="relative">{tab.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: React.ReactNode
  wide?: boolean
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Focus dialog container only if focus is not already inside a child (preserves input autoFocus & typing)
    if (panel.current && !panel.current.contains(document.activeElement)) {
      panel.current.focus()
    }
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/30 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            tabIndex={-1}
            className={cn(
              'safe-area-pb max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-card p-4 pb-6 outline-none sm:rounded-3xl sm:p-6 md:p-8',
              wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
            )}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
          >
            <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />
            <div className="mb-4 flex items-start justify-between gap-3 sm:mb-5">
              <div className="flex flex-col gap-1">
                <h2 id={`${id}-title`} className="font-serif text-2xl text-primary">
                  {title}
                </h2>
                {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-muted text-foreground hover:bg-secondary"
                aria-label="Close dialog"
              >
                <X className="size-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Meter({ value, className, tone = 'primary' }: { value: number; className?: string; tone?: 'primary' | 'coral' }) {
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-secondary', className)} aria-hidden="true">
      <motion.div
        className={cn('h-full rounded-full', tone === 'coral' ? 'bg-accent' : 'bg-primary')}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  )
}
