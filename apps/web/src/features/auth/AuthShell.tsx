import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Logo } from '@/components/ui/Logo'
import { images, imageAlt } from '@/data/images'

interface Props {
  title: string
  subtitle: string
  children: ReactNode
  footer?: ReactNode
}

/**
 * Shared split-screen chrome for all authentication screens:
 * branded panel on the left, form on the right (stacked on mobile).
 */
export function AuthShell({ title, subtitle, children, footer }: Props) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[0.95fr_1.05fr]">
      {/* Brand panel */}
      <aside className="relative isolate hidden overflow-hidden bg-ink lg:block">
        <img
          src={images.studentSingleLaptop}
          alt=""
          className="absolute inset-0 -z-20 size-full object-cover opacity-40"
          aria-hidden="true"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-ink via-ink/92 to-ink/70" />
        <div
          className="absolute -bottom-24 -left-20 -z-10 size-80 rounded-full bg-brand/20 blur-[110px]"
          aria-hidden="true"
        />

        <div className="relative flex h-full flex-col justify-between p-10 xl:p-12">
          <Link to="/" aria-label="ROBOHUB home">
            <Logo variant="dark" size="md" />
          </Link>

          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-bright">
              Scan · Verify · Attend
            </p>
            <p className="mt-4 max-w-sm font-display text-3xl font-extrabold leading-tight text-white">
              Reliable classroom attendance, verified in seconds.
            </p>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-cream/65">
              Dynamic QR access, university identification and ESP32 Bluetooth
              verification — combined into one dependable record.
            </p>
            <img
              src={images.studentsCampusPhone}
              alt={imageAlt.studentsCampusPhone}
              className="mt-8 h-32 w-full max-w-sm rounded-xl object-cover opacity-90"
              loading="lazy"
            />
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-cream/60">
            Learn · Build · Innovate · Inspire
          </p>
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex items-center justify-center bg-cream-light px-5 py-12 sm:px-10">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md"
        >
          <div className="lg:hidden">
            <Link to="/" aria-label="ROBOHUB home">
              <Logo size="md" />
            </Link>
          </div>

          <h1 className="mt-6 font-display text-2xl font-extrabold tracking-tight text-ink lg:mt-0">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{subtitle}</p>

          <div className="mt-7">{children}</div>

          {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
        </motion.div>
      </main>
    </div>
  )
}
