import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand'

const tones: Record<Tone, string> = {
  neutral: 'bg-ink/8 text-charcoal border-ink/12',
  success: 'bg-success-soft text-success border-success/25',
  warning: 'bg-warning-soft text-warning border-warning/30',
  danger: 'bg-danger-soft text-danger border-danger/25',
  info: 'bg-info-soft text-info border-info/25',
  brand: 'bg-brand-soft text-brand border-brand/25',
}

interface BadgeProps {
  tone?: Tone
  children: ReactNode
  className?: string
  /** Leading glyph — status is never communicated by colour alone. */
  icon?: ReactNode
}

export function Badge({ tone = 'neutral', children, className, icon }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5',
        'text-[11px] font-semibold uppercase tracking-wide',
        tones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

/** Status badge with a word, a glyph and a tone — accessible by design. */
export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: Tone; label: string; dot: string }> = {
    present: { tone: 'success', label: 'Present', dot: '●' },
    enrolled: { tone: 'success', label: 'Enrolled', dot: '●' },
    active: { tone: 'success', label: 'Active', dot: '●' },
    pending: { tone: 'warning', label: 'Pending', dot: '◐' },
    paused: { tone: 'warning', label: 'Paused', dot: '◐' },
    failed: { tone: 'danger', label: 'Failed', dot: '✕' },
    rejected: { tone: 'danger', label: 'Rejected', dot: '✕' },
    suspended: { tone: 'danger', label: 'Suspended', dot: '✕' },
    revoked: { tone: 'danger', label: 'Revoked', dot: '✕' },
    withdrawn: { tone: 'neutral', label: 'Withdrawn', dot: '—' },
    ended: { tone: 'neutral', label: 'Ended', dot: '—' },
    expired: { tone: 'neutral', label: 'Expired', dot: '—' },
    inactive: { tone: 'neutral', label: 'Inactive', dot: '—' },
    registered: { tone: 'info', label: 'Registered', dot: '◇' },
  }
  const cfg = map[status] ?? { tone: 'neutral' as Tone, label: status, dot: '•' }
  return (
    <Badge tone={cfg.tone} icon={<span aria-hidden="true">{cfg.dot}</span>}>
      {cfg.label}
    </Badge>
  )
}
