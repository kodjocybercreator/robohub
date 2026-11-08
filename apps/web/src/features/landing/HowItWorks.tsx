import { motion, useReducedMotion } from 'framer-motion'
import {
  Presentation,
  QrCode,
  ScanLine,
  Bluetooth,
  BadgeCheck,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const ease = [0.22, 1, 0.36, 1] as const

interface Step {
  icon: LucideIcon
  title: string
  body: string
}

const steps: Step[] = [
  { icon: Presentation, title: 'Lecturer starts attendance', body: 'Select the class, classroom and registered beacon, then start the session from the dashboard.' },
  { icon: QrCode, title: 'Website generates a dynamic QR code', body: 'A secure, time-limited code appears on screen and refreshes according to the configured policy.' },
  { icon: ScanLine, title: 'Student scans QR and enters university ID', body: 'The attendance page opens and the student confirms their identity against the student record.' },
  { icon: Bluetooth, title: 'Phone detects the registered ESP32 beacon', body: 'The mobile layer scans for the classroom beacon and reads its session-specific advertisement.' },
  { icon: BadgeCheck, title: 'Backend validates and confirms', body: 'Enrolment, session, beacon, token and duplicate checks must all pass before attendance is recorded.' },
]

export function HowItWorks() {
  const reduce = useReducedMotion()

  return (
    <section id="how-it-works" className="scroll-mt-24 bg-ink py-20 text-cream sm:py-24">
      <div className="container-page">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">How it works</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Five steps from lecture hall to confirmed record
          </h2>
          <p className="mt-4 text-base leading-relaxed text-cream/70">
            Attendance is only recorded after every required check succeeds. If any
            check fails, nothing is written and the student sees exactly why.
          </p>
        </div>

        <ol className="relative mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-5 lg:gap-4">
          {/* Connecting line (desktop) */}
          <span
            className="absolute left-0 right-0 top-[46px] hidden h-px bg-gradient-to-r from-brand/10 via-brand/50 to-brand/10 lg:block"
            aria-hidden="true"
          />

          {steps.map((s, i) => (
            <motion.li
              key={s.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.5, delay: i * 0.09, ease }}
              className="relative"
            >
              <div className="relative rounded-[var(--radius-card)] border border-white/10 bg-charcoal/70 p-5 transition-colors duration-300 hover:border-brand/40">
                {/* Step number + node */}
                <div className="flex items-center gap-3">
                  <span className="relative z-10 flex size-11 items-center justify-center rounded-xl bg-brand text-sm font-extrabold text-white">
                    {i + 1}
                    {!reduce && (
                      <motion.span
                        className="absolute inset-0 rounded-xl border border-brand"
                        initial={{ scale: 1, opacity: 0.5 }}
                        whileInView={{ scale: 1.5, opacity: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 1.6, delay: 0.4 + i * 0.15, repeat: Infinity, repeatDelay: 3 }}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <s.icon className="size-5 text-brand" aria-hidden="true" />
                </div>

                <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-cream/45">
                  Step {i + 1}
                </p>
                <h3 className="mt-1 font-display text-sm font-bold leading-snug text-white">
                  {s.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-cream/60">{s.body}</p>
              </div>
            </motion.li>
          ))}
        </ol>

        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mt-10 flex flex-col items-start gap-4 rounded-2xl border border-success/30 bg-success/10 p-5 sm:flex-row sm:items-center"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-success text-white">
            <BadgeCheck className="size-6" aria-hidden="true" />
          </span>
          <div>
            <p className="font-display text-base font-bold text-white">
              Student's phone shows: Attendance Successful
            </p>
            <p className="mt-1 text-sm text-cream/70">
              With student name, ID, course, classroom, confirmation time and a unique
              attendance reference number.
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
