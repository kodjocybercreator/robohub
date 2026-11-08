import { motion, useReducedMotion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { ArrowRight, PlayCircle } from 'lucide-react'
import { images, imageAlt } from '@/data/images'
import { BleSignal } from './BleSignal'

const ease = [0.22, 1, 0.36, 1] as const

/**
 * Dark hero with a slow parallax photograph, a soft red glow and the
 * animated beacon-to-phone verification graphic.
 */
export function Hero() {
  const reduce = useReducedMotion()

  return (
    <section className="relative isolate overflow-hidden bg-ink">
      {/* Photograph */}
      <motion.div
        className="absolute inset-0 -z-20"
        initial={{ scale: 1.08 }}
        animate={reduce ? { scale: 1.02 } : { scale: 1 }}
        transition={{ duration: 18, ease: 'easeOut' }}
        aria-hidden="true"
      >
        <img
          src={images.heroCodingLab}
          alt=""
          className="size-full object-cover object-center opacity-45"
        />
      </motion.div>

      {/* Readability overlay + brand glow */}
      <div
        className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/88 to-ink/45"
        aria-hidden="true"
      />
      <div
        className="absolute -left-32 top-1/4 -z-10 size-[32rem] rounded-full bg-brand/22 blur-[130px]"
        aria-hidden="true"
      />
      <div
        className="absolute -right-24 bottom-0 -z-10 size-[26rem] rounded-full bg-brand-deep/18 blur-[120px]"
        aria-hidden="true"
      />

      <div className="container-page relative py-20 sm:py-24 lg:py-32">
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          {/* Copy */}
          <div>
            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease }}
              className="inline-flex items-center gap-2 rounded-full border border-brand/40 bg-brand/12 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-white"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-brand" aria-hidden="true" />
              Scan · Verify · Attend
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.06, ease }}
              className="mt-6 font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl"
            >
              Attendance, Verified.
              <br />
              <span className="text-brand">Presence, Confirmed.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.14, ease }}
              className="mt-6 max-w-xl text-base leading-relaxed text-cream/75 sm:text-lg"
            >
              An intelligent university attendance platform combining dynamic QR access,
              student identification and ESP32 Bluetooth verification to make classroom
              attendance more reliable.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.22, ease }}
              className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center"
            >
              <Link
                to="/student/login"
                className="group inline-flex h-13 items-center justify-center gap-2 rounded-lg bg-brand px-7 text-base font-semibold text-white shadow-[0_10px_30px_-12px_rgba(198,40,40,0.9)] transition-colors hover:bg-brand-deep"
              >
                Access Student Portal
                <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" />
              </Link>
              <a
                href="#how-it-works"
                className="group inline-flex h-13 items-center justify-center gap-2 rounded-lg border border-white/25 px-7 text-base font-semibold text-white transition-colors hover:border-white/60 hover:bg-white/8"
              >
                <PlayCircle className="size-5" aria-hidden="true" />
                Explore How It Works
              </a>
            </motion.div>

            {/* Trust strip */}
            <motion.dl
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.34 }}
              className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/12 pt-6"
            >
              {[
                ['3-layer', 'verification'],
                ['Real-time', 'monitoring'],
                ['One tap', 'to attend'],
              ].map(([a, b]) => (
                <div key={a}>
                  <dt className="font-display text-lg font-extrabold text-white sm:text-xl">{a}</dt>
                  <dd className="text-xs uppercase tracking-wider text-cream/55">{b}</dd>
                </div>
              ))}
            </motion.dl>
          </div>

          {/* Visual */}
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.2, ease }}
            className="relative"
          >
            <div className="overflow-hidden rounded-3xl border border-white/12 shadow-pop">
              <img
                src={images.studentsLaptopOffice}
                alt={imageAlt.studentsLaptopOffice}
                className="aspect-[4/3] w-full object-cover"
                loading="eager"
              />
              <div className="bg-gradient-to-t from-ink/95 via-ink/70 to-transparent p-4 pt-14 sm:p-5 sm:pt-16">
                <BleSignal compact />
                <p className="mt-3 text-xs leading-relaxed text-cream/60">
                  The classroom beacon broadcasts a session-specific token. The student's
                  phone detects it and submits proof of presence for server-side validation.
                </p>
              </div>
            </div>

            {/* Floating QR chip */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.6, ease }}
              className="absolute -left-3 top-6 hidden rounded-xl border border-white/15 bg-cream px-3.5 py-2.5 shadow-pop sm:block"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Live session</p>
              <p className="font-display text-sm font-extrabold text-ink">QR active · 04:00</p>
            </motion.div>
          </motion.div>
        </div>
      </div>

      {/* Wave divider */}
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-brand/60 to-transparent" aria-hidden="true" />
    </section>
  )
}
