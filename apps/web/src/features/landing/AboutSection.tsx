import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { ArrowRight, GraduationCap, Wrench, Lightbulb } from 'lucide-react'
import { images, imageAlt } from '@/data/images'

const ease = [0.22, 1, 0.36, 1] as const

export function AboutSection() {
  return (
    <section id="about" className="scroll-mt-24 bg-cream py-20 sm:py-24">
      <div className="container-page grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        {/* Imagery */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.6, ease }}
          className="relative"
        >
          <div className="overflow-hidden rounded-3xl border border-line shadow-lift">
            <img
              src={images.studentCampusLaptop}
              alt={imageAlt.studentCampusLaptop}
              className="aspect-[4/3] w-full object-cover"
              loading="lazy"
            />
          </div>
          <div className="absolute -bottom-6 -right-2 hidden max-w-[15rem] rounded-2xl border border-line bg-paper p-4 shadow-pop sm:block">
            <img
              src={images.studentsCampusPhone}
              alt={imageAlt.studentsCampusPhone}
              className="h-24 w-full rounded-lg object-cover"
              loading="lazy"
            />
            <p className="mt-2.5 text-xs font-medium leading-snug text-muted">
              Built for the way students already use their phones.
            </p>
          </div>
        </motion.div>

        {/* Copy */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.6, ease }}
        >
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">About the system</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
            Built by Team ROBOHUB
          </h2>

          <p className="mt-3 font-display text-lg font-bold tracking-tight text-ink">
            ROBOHUB
          </p>
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-brand">
            Learn · Build · Innovate · Inspire
          </p>

          <div className="mt-5 space-y-4 text-base leading-relaxed text-muted">
            <p>
              The ROBOHUB Attendance System is a practical application of Robotics,
              Artificial Intelligence and software engineering — designed and built by
              a student team to solve a problem every lecturer and student recognises.
            </p>
            <p>
              Rather than relying on a single signal, the platform combines dynamic QR
              access, university identification and Bluetooth Low Energy beacon
              detection so that a recorded presence is supported by several independent
              checks.
            </p>
          </div>

          <ul className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              { icon: GraduationCap, label: 'Student-built', note: 'By a university robotics team' },
              { icon: Wrench, label: 'Hardware-ready', note: 'ESP32 BLE beacon support' },
              { icon: Lightbulb, label: 'Honest design', note: 'No claim of absolute proof' },
            ].map((item, i) => (
              <motion.li
                key={item.label}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: i * 0.08, ease }}
                className="rounded-xl border border-line bg-paper p-4"
              >
                <item.icon className="size-5 text-brand" aria-hidden="true" />
                <p className="mt-2.5 font-display text-sm font-bold text-ink">{item.label}</p>
                <p className="mt-0.5 text-xs text-muted">{item.note}</p>
              </motion.li>
            ))}
          </ul>

          <Link
            to="/support"
            className="group mt-8 inline-flex items-center gap-2 text-sm font-semibold text-brand transition-colors hover:text-brand-deep"
          >
            Read about system limitations and support
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </motion.div>
      </div>
    </section>
  )
}

/** Closing call-to-action band. */
export function CtaBand() {
  return (
    <section className="relative isolate overflow-hidden bg-ink py-16 sm:py-20">
      <div
        className="absolute -left-20 top-0 -z-10 size-80 rounded-full bg-brand/20 blur-[110px]"
        aria-hidden="true"
      />
      <div className="container-page relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
        <div className="max-w-xl">
          <h2 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Ready to run your first session?
          </h2>
          <p className="mt-3 text-base leading-relaxed text-cream/70">
            Sign in to start attendance for a class, or open the student portal to
            verify your presence in the room.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            to="/login"
            className="group inline-flex h-13 items-center justify-center gap-2 rounded-lg bg-brand px-7 text-base font-semibold text-white transition-colors hover:bg-brand-deep"
          >
            Lecturer Login
            <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" />
          </Link>
          <Link
            to="/student/login"
            className="inline-flex h-13 items-center justify-center rounded-lg border border-white/25 px-7 text-base font-semibold text-white transition-colors hover:border-white/60 hover:bg-white/8"
          >
            Student Portal
          </Link>
        </div>
      </div>
    </section>
  )
}
