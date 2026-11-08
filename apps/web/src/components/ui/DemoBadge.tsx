import { FlaskConical } from 'lucide-react'
import { useStore } from '@/store/StoreProvider'
import { cn } from '@/lib/cn'

/**
 * Persistent indicator that this build runs on local sample data.
 *
 * Shown wherever data is displayed so demonstration records are never
 * mistaken for live institutional data. It disappears automatically once
 * a real backend is connected (demoMode becomes false).
 */
export function DemoBadge({
  compact = false,
  className,
}: {
  compact?: boolean
  className?: string
}) {
  const { demoMode } = useStore()
  if (!demoMode) return null

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning-soft px-2.5 py-1',
        'text-[10px] font-bold uppercase tracking-[0.12em] text-warning',
        className,
      )}
      title="This build stores data in your browser. No server is connected."
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      {compact ? 'Demo' : 'Demo mode'}
    </span>
  )
}
