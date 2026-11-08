import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { SearchX } from 'lucide-react'
import { Logo } from '@/components/ui/Logo'

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-cream-light px-6 py-16 text-center">
      <Logo size="sm" />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mt-10"
      >
        <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-brand-soft text-brand">
          <SearchX className="size-8" aria-hidden="true" />
        </div>
        <p className="mt-6 font-display text-6xl font-extrabold tracking-tight text-ink">404</p>
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Page not found</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
          The page you are looking for doesn't exist or may have been moved.
          Check the address, or head back to the homepage.
        </p>

        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            to="/"
            className="rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
          >
            Return home
          </Link>
          <Link
            to="/support"
            className="rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
          >
            Visit help centre
          </Link>
        </div>
      </motion.div>
    </div>
  )
}
