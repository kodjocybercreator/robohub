import { animate, motion, useInView, useReducedMotion } from 'framer-motion'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('animate-pulse rounded-lg bg-ink/6', className)}
      aria-hidden="true"
    />
  )
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className={cn('h-4', c === 0 ? 'w-1/4' : 'w-1/5')} />
          ))}
        </div>
      ))}
    </div>
  )
}

interface StatCardProps {
  label: string
  value: number
  suffix?: string
  prefix?: string
  icon?: ReactNode
  hint?: string
  tone?: 'default' | 'brand' | 'success' | 'warning'
}

const toneMap = {
  default: 'bg-ink/6 text-ink',
  brand: 'bg-brand-soft text-brand',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
}

/**
 * Summary card whose number counts up when it first scrolls into view.
 *
 * The rendered text always carries the real value: a card that is skipped
 * past (or never reached) must never sit on its placeholder. The count-up
 * resets to zero in a layout effect — before paint — so viewers never see
 * the final number flash first. Reduced-motion users get no animation.
 */
export function StatCard({ label, value, suffix = '', prefix = '', icon, hint, tone = 'default' }: StatCardProps) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: '-40px' })
  const reduce = useReducedMotion()

  useLayoutEffect(() => {
    if (!inView) return
    if (reduce) return
    const node = ref.current?.querySelector<HTMLElement>('[data-count]')
    if (!node) return
    // Reset before the browser paints so the count-up starts from zero
    // without a single frame showing the finished number.
    node.textContent = `${prefix}0${suffix}`
    const controls = animate(0, value, {
      duration: 1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        node.textContent = `${prefix}${Math.round(v).toLocaleString()}${suffix}`
      },
    })
    return () => controls.stop()
  }, [inView, value, prefix, suffix, reduce])

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-[var(--radius-card)] border border-line bg-paper p-4 shadow-card sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        {icon && <span className={cn('rounded-lg p-2', toneMap[tone])}>{icon}</span>}
      </div>
      <p
        data-count
        className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink tabular"
      >
        {`${prefix}${value.toLocaleString()}${suffix}`}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </motion.div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {icon && (
        <div className="mb-4 rounded-2xl bg-cream p-4 text-muted" aria-hidden="true">
          {icon}
        </div>
      )}
      <h3 className="font-display text-base font-bold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')

  return (
    <span
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-white',
        className,
      )}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  )
}
