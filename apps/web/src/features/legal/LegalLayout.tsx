import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

interface Props {
  eyebrow: string
  title: string
  intro: string
  children: ReactNode
  updated?: string
}

/** Shared chrome for long-form public pages (privacy, terms, support). */
export function LegalLayout({ eyebrow, title, intro, children, updated }: Props) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="bg-cream-light py-14 sm:py-20"
    >
      <div className="container-page max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">{eyebrow}</p>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {title}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted">{intro}</p>
        {updated && (
          <p className="mt-3 text-xs text-muted">Last updated: {updated}</p>
        )}
        <div className="mt-10 space-y-8">{children}</div>
      </div>
    </motion.article>
  )
}

export function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display text-lg font-bold text-ink">{heading}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  )
}
