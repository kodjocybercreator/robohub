import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import { ChevronDown, Mail, LifeBuoy, QrCode, Bluetooth, Smartphone, Clock, MonitorX } from 'lucide-react'
import { LegalLayout } from '@/features/legal/LegalLayout'

interface Faq {
  id: string
  icon: React.ComponentType<{ className?: string }>
  question: string
  answer: string
}

const faqs: Faq[] = [
  {
    id: 'student-attendance',
    icon: QrCode,
    question: 'How do students mark attendance?',
    answer:
      'Scan the QR code displayed by your lecturer. The attendance page opens automatically — enter your University ID, review the class details, then tap MARK ME PRESENT. Your phone searches for the classroom beacon and, once verified, your attendance is confirmed with a reference number.',
  },
  {
    id: 'lecturer-start',
    icon: LifeBuoy,
    question: 'How do lecturers start an attendance session?',
    answer:
      'Sign in, open Start Attendance from the sidebar, select your class, the classroom and an available registered beacon, set the duration, then click START ATTENDANCE. A time-limited QR code appears immediately along with the live attendance count.',
  },
  {
    id: 'bluetooth',
    icon: Bluetooth,
    question: 'How do I enable Bluetooth?',
    answer:
      'On Android: Settings → Connected devices → Bluetooth → On. On iPhone: Settings → Bluetooth → On. Also confirm location permission is granted if your device requires it for scanning. Then return to the attendance page and tap TRY AGAIN.',
  },
  {
    id: 'beacon-not-found',
    icon: Bluetooth,
    question: 'The classroom beacon is not detected. What should I do?',
    answer:
      'First confirm Bluetooth is on and that you are inside the correct classroom. Ask your lecturer to confirm the beacon is powered and assigned to the current session. Move closer to the device — it is usually mounted centrally — then retry. The system will never mark you present without a successful detection.',
  },
  {
    id: 'qr-expired',
    icon: Clock,
    question: 'The QR code expired. What now?',
    answer:
      'QR codes rotate regularly as a security measure. Ask your lecturer to display the current code, then scan again. If you were mid-verification when it expired, no attendance was recorded — simply retry with the new code.',
  },
  {
    id: 'duplicate',
    icon: QrCode,
    question: 'It says I have already attended this session.',
    answer:
      'Duplicate submissions are blocked by design, so your earlier confirmation stands. Check your student dashboard for the existing record and its reference number.',
  },
  {
    id: 'compatibility',
    icon: Smartphone,
    question: 'Which devices are supported?',
    answer:
      'The web interface works on any modern browser. Bluetooth scanning requires the native mobile build on Android 8+ or iOS 15+. Desktop browsers cannot scan BLE advertisements — if you are on a laptop, use the attendance page on your phone instead.',
  },
  {
    id: 'not-enrolled',
    icon: MonitorX,
    question: 'I am told I am not registered for this class.',
    answer:
      'Attendance is restricted to students on the approved class roster. Ask your lecturer to approve your enrolment request from the Enrolment Management screen, or share the class enrolment link with your classmates.',
  },
]

export default function SupportPage() {
  const [open, setOpen] = useState<string | null>(faqs[0].id)

  return (
    <LegalLayout
      eyebrow="Help & Support"
      title="How can we help?"
      intro="Answers to the questions students and lecturers ask most often."
    >
      <div className="space-y-3">
        {faqs.map((faq) => {
          const isOpen = open === faq.id
          return (
            <div key={faq.id} className="overflow-hidden rounded-xl border border-line bg-paper">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : faq.id)}
                aria-expanded={isOpen}
                aria-controls={`${faq.id}-panel`}
                className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-cream-light"
              >
                <span className="flex items-center gap-3">
                  <faq.icon className="size-4 shrink-0 text-brand" aria-hidden="true" />
                  <span className="font-display text-sm font-bold text-ink">{faq.question}</span>
                </span>
                <motion.span
                  animate={{ rotate: isOpen ? 180 : 0 }}
                  transition={{ duration: 0.22 }}
                  className="shrink-0 text-muted"
                >
                  <ChevronDown className="size-5" aria-hidden="true" />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    id={`${faq.id}-panel`}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <p className="border-t border-line px-4 py-3.5 text-sm leading-relaxed text-muted">
                      {faq.answer}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      <div className="rounded-2xl border border-line bg-paper p-6">
        <h2 className="font-display text-lg font-bold text-ink">Still need help?</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Contact the support team and include your class, date and a screenshot of the
          message you saw. This helps us resolve the issue quickly.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <a
            href="mailto:support@robohub.edu.gh"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
          >
            <Mail className="size-4" aria-hidden="true" />
            support@robohub.edu.gh
          </a>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
          >
            Back to home
          </Link>
        </div>
      </div>
    </LegalLayout>
  )
}
