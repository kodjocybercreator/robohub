import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ShieldAlert } from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { useAuth } from '@/store/AuthProvider'

/** 403 — signed in, but not permitted to see this area. */
export function ForbiddenPage() {
  const { session } = useAuth()

  const home = session?.role === 'student' ? '/student' : session?.role === 'lecturer' ? '/lecturer' : '/admin'

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-cream-light px-6 py-16 text-center">
      <Logo size="sm" />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mt-10"
      >
        <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          <ShieldAlert className="size-8" aria-hidden="true" />
        </div>
        <p className="mt-6 font-display text-6xl font-extrabold tracking-tight text-ink">403</p>
        <h1 className="mt-3 font-display text-xl font-bold text-ink">Access denied</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
          Your account does not have permission to open this area. If you believe this is a
          mistake, contact your administrator.
        </p>

        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            to={home}
            className="rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
          >
            Go to my dashboard
          </Link>
          <Link
            to="/"
            className="rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
          >
            Return home
          </Link>
        </div>
      </motion.div>
    </div>
  )
}

export default ForbiddenPage
