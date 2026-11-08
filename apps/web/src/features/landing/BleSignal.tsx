import { motion, useReducedMotion } from 'framer-motion'
import { Smartphone, Radio } from 'lucide-react'

/**
 * Animated BLE verification graphic.
 *
 * A beacon emits expanding circular waves; a phone receives them and the
 * indicator moves from pending to verified. Paused entirely under
 * prefers-reduced-motion.
 */
export function BleSignal({ compact = false }: { compact?: boolean }) {
  const reduce = useReducedMotion()

  const waves = [0, 1, 2]

  return (
    <div
      className={`relative flex items-center justify-between gap-4 rounded-2xl border border-white/12 bg-black/45 p-4 backdrop-blur-sm sm:gap-6 sm:p-5 ${
        compact ? '' : 'sm:p-6'
      }`}
    >
      {/* Beacon */}
      <div className="relative flex flex-col items-center gap-2">
        <div className="relative flex size-14 items-center justify-center rounded-2xl bg-brand">
          <Radio className="size-6 text-white" aria-hidden="true" />
          {!reduce &&
            waves.map((i) => (
              <motion.span
                key={i}
                className="absolute inset-0 rounded-2xl border border-brand"
                initial={{ scale: 1, opacity: 0.55 }}
                animate={{ scale: 2.1, opacity: 0 }}
                transition={{
                  duration: 2.4,
                  repeat: Infinity,
                  delay: i * 0.8,
                  ease: 'easeOut',
                }}
                aria-hidden="true"
              />
            ))}
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wider text-cream/70">
          ESP32 Beacon
        </span>
      </div>

      {/* Travelling signal */}
      <div className="relative h-px flex-1 bg-gradient-to-r from-brand/20 via-white/25 to-brand/20">
        {!reduce && (
          <motion.span
            className="absolute -top-1 size-2 rounded-full bg-brand shadow-[0_0_12px_3px_rgba(198,40,40,0.7)]"
            initial={{ left: '0%', opacity: 0 }}
            animate={{ left: ['0%', '100%'], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}
            aria-hidden="true"
          />
        )}
        <span className="absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-cream/50">
          BLE advertisement
        </span>
      </div>

      {/* Phone */}
      <div className="flex flex-col items-center gap-2">
        <motion.div
          className="relative flex size-14 items-center justify-center rounded-2xl border border-white/20 bg-white/10"
          animate={reduce ? undefined : { scale: [1, 1.06, 1] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Smartphone className="size-6 text-cream" aria-hidden="true" />
        </motion.div>
        <span className="text-[10px] font-bold uppercase tracking-wider text-cream/70">
          Student phone
        </span>
      </div>
    </div>
  )
}
