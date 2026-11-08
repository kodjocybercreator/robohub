import { motion } from 'framer-motion'
import {
  QrCode,
  Radio,
  IdCard,
  Activity,
  Database,
  BarChart3,
  ShieldCheck,
  Cpu,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const ease = [0.22, 1, 0.36, 1] as const

interface Feature {
  icon: LucideIcon
  title: string
  body: string
}

const features: Feature[] = [
  { icon: QrCode, title: 'QR-based attendance access', body: 'Lecturers start a session and a time-limited QR code appears. Students scan to join — no permanent secrets embedded.' },
  { icon: Radio, title: 'ESP32 classroom verification', body: 'A registered beacon in the room broadcasts session-specific proof that the phone must detect before attendance is accepted.' },
  { icon: IdCard, title: 'Student identification', body: 'Students confirm who they are with their university ID, checked against the official student record.' },
  { icon: Activity, title: 'Real-time lecturer monitoring', body: 'Watch arrivals update live as students verify, with present, pending and absent counts in one view.' },
  { icon: Database, title: 'Centralised attendance records', body: 'Every session, roster and result stored in one place with a unique reference for each confirmed entry.' },
  { icon: BarChart3, title: 'Attendance analytics', body: 'Course, class and student trends over weeks and months, exportable to CSV, Excel and PDF.' },
  { icon: ShieldCheck, title: 'Secure session management', body: 'Expiring tokens, server-side checks, duplicate prevention and a full audit trail of significant actions.' },
  { icon: Cpu, title: 'Portable BLE beacon hardware', body: 'A rechargeable ESP32 device that begins broadcasting when switched on — move it between rooms without reprogramming.' },
]

export function FeatureGrid() {
  return (
    <section id="features" className="scroll-mt-24 bg-cream-light py-20 sm:py-24">
      <div className="container-page">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">Features</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            Everything a reliable attendance system needs
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted">
            Built as one connected platform — not a collection of disconnected tools —
            so identification, verification and reporting always agree with each other.
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f, i) => (
            <motion.article
              key={f.title}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.45, delay: (i % 4) * 0.07, ease }}
              className="group relative rounded-[var(--radius-card)] border border-line bg-paper p-5 shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-brand/30 hover:shadow-lift"
            >
              <span className="inline-flex rounded-xl bg-brand-soft p-3 text-brand transition-colors group-hover:bg-brand group-hover:text-white">
                <f.icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-base font-bold leading-snug text-ink">
                {f.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
              <span
                className="absolute inset-x-5 bottom-0 h-0.5 origin-left scale-x-0 bg-brand transition-transform duration-300 group-hover:scale-x-100"
                aria-hidden="true"
              />
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  )
}
