import { motion } from 'framer-motion'
import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface TabItem {
  id: string
  label: string
  count?: number
  icon?: ReactNode
}

interface TabsProps {
  items: TabItem[]
  value: string
  onChange: (id: string) => void
  className?: string
}

/** Animated tab bar — the active indicator slides rather than jumps. */
export function Tabs({ items, value, onChange, className }: TabsProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState({ left: 0, width: 0 })

  const measure = (id: string) => {
    const container = containerRef.current
    if (!container) return
    const el = container.querySelector<HTMLElement>(`[data-tab="${id}"]`)
    if (!el) return
    setIndicator({ left: el.offsetLeft, width: el.offsetWidth })
  }

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={cn(
        'relative flex gap-1 overflow-x-auto border-b border-line px-1',
        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
      onLoadCapture={() => measure(value)}
    >
      {items.map((item) => {
        const active = item.id === value
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-tab={item.id}
            onClick={() => {
              onChange(item.id)
              requestAnimationFrame(() => measure(item.id))
            }}
            className={cn(
              'relative flex shrink-0 items-center gap-2 px-4 py-3 text-sm font-semibold transition-colors',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular',
                  active ? 'bg-brand text-white' : 'bg-ink/8 text-muted',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        )
      })}
      <motion.span
        className="absolute bottom-0 h-0.5 bg-brand"
        initial={false}
        animate={{ left: indicator.left, width: indicator.width }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
        aria-hidden="true"
      />
    </div>
  )
}
