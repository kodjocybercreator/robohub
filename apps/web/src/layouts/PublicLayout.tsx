import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Menu, X, ArrowRight } from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { cn } from '@/lib/cn'

const navItems = [
  { label: 'Home', href: '/' },
  { label: 'About the System', href: '/#about' },
  { label: 'How It Works', href: '/#how-it-works' },
  { label: 'Features', href: '/#features' },
  { label: 'Contact & Support', href: '/support' },
]

/**
 * Public chrome: sticky navigation with an animated mobile menu,
 * plus the site footer.
 */
export function PublicLayout({ children }: { children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const location = useLocation()
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Close the mobile menu whenever the route changes.
  useEffect(() => setOpen(false), [location.pathname, location.hash])

  // Escape closes and returns focus to the trigger.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const isHome = location.pathname === '/'

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to content
      </a>

      <header
        className={cn(
          'sticky top-0 z-50 transition-all duration-300',
          scrolled || !isHome
            ? 'border-b border-line bg-cream-light/95 backdrop-blur-md'
            : 'border-b border-transparent bg-ink/70 backdrop-blur-md',
        )}
      >
        <div className="container-page flex h-16 items-center justify-between gap-4 md:h-[72px]">
          <Link to="/" aria-label="ROBOHUB Attendance System — home" className="shrink-0">
            <Logo variant={scrolled || !isHome ? 'light' : 'dark'} size="sm" />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => (
              <NavLink
                key={item.label}
                to={item.href}
                className={({ isActive }) =>
                  cn(
                    'relative rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    scrolled || !isHome
                      ? 'text-charcoal hover:text-ink'
                      : 'text-cream/80 hover:text-white',
                    isActive && item.href === location.pathname && 'text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {item.label}
                    {isActive && item.href === location.pathname && (
                      <motion.span
                        layoutId="nav-underline"
                        className="absolute inset-x-3 -bottom-0.5 h-0.5 bg-brand"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      />
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <Link
              to="/student/login"
              className={cn(
                'rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors',
                scrolled || !isHome
                  ? 'text-ink hover:bg-ink/6'
                  : 'text-cream hover:bg-white/10',
              )}
            >
              Student Portal
            </Link>
            <Link
              to="/login"
              className="group inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-deep"
            >
              Lecturer Login
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          <button
            ref={menuButtonRef}
            type="button"
            className={cn(
              'rounded-lg p-2 transition-colors lg:hidden',
              scrolled || !isHome
                ? 'text-ink hover:bg-ink/6'
                : 'text-cream hover:bg-white/10',
            )}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={open ? 'close' : 'menu'}
                initial={{ rotate: -90, opacity: 0 }}
                animate={{ rotate: 0, opacity: 1 }}
                exit={{ rotate: 90, opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="block"
              >
                {open ? <X className="size-6" /> : <Menu className="size-6" />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>

        <AnimatePresence>
          {open && (
            <motion.div
              id="mobile-menu"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t border-line bg-cream-light lg:hidden"
            >
              <nav aria-label="Mobile" className="container-page flex flex-col gap-1 py-4">
                {navItems.map((item, i) => (
                  <motion.div
                    key={item.label}
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.04 * i, duration: 0.25 }}
                  >
                    <Link
                      to={item.href}
                      className="block rounded-lg px-3 py-3 text-base font-medium text-ink transition-colors hover:bg-ink/6"
                    >
                      {item.label}
                    </Link>
                  </motion.div>
                ))}
                <div className="mt-3 flex flex-col gap-2 border-t border-line pt-4">
                  <Link
                    to="/student/login"
                    className="rounded-lg border border-line-strong bg-white px-4 py-3 text-center text-sm font-semibold text-ink"
                  >
                    Student Portal
                  </Link>
                  <Link
                    to="/login"
                    className="rounded-lg bg-brand px-4 py-3 text-center text-sm font-semibold text-white"
                  >
                    Lecturer Login
                  </Link>
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/*
       * Layout route: App.tsx mounts <PublicLayout /> as the element of a
       * parent route with nested children, so those pages arrive through
       * <Outlet />. `children` is kept for direct use, but the Outlet
       * fallback is what actually renders the public pages.
       */}
      <main id="main" className="flex-1">
        {children ?? <Outlet />}
      </main>

      <SiteFooter />
    </div>
  )
}

function SiteFooter() {
  return (
    <footer className="bg-ink text-cream">
      <div className="container-page py-14">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <Logo variant="dark" size="md" />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-cream/70">
              An intelligent university attendance platform combining dynamic QR access,
              student identification and ESP32 Bluetooth verification to make classroom
              attendance more reliable.
            </p>
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-brand-bright">
              Scan. Verify. Attend.
            </p>
          </div>

          <nav aria-label="Footer">
            <h2 className="text-xs font-bold uppercase tracking-wider text-cream/50">Platform</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              {[
                { label: 'Home', href: '/' },
                { label: 'How It Works', href: '/#how-it-works' },
                { label: 'Features', href: '/#features' },
                { label: 'Student Portal', href: '/student/login' },
                { label: 'Lecturer Login', href: '/login' },
              ].map((l) => (
                <li key={l.label}>
                  <Link to={l.href} className="text-cream/70 transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-cream/50">Support</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              {[
                { label: 'Help Centre', href: '/support' },
                { label: 'Privacy Policy', href: '/privacy' },
                { label: 'Terms of Use', href: '/terms' },
              ].map((l) => (
                <li key={l.label}>
                  <Link to={l.href} className="text-cream/70 transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-cream/60">
              <a href="mailto:support@robohub.edu.gh" className="hover:text-white">
                support@robohub.edu.gh
              </a>
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-6 text-xs text-cream/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} ROBOHUB Attendance System. Developed by Team ROBOHUB.</p>
          <p className="uppercase tracking-[0.2em]">Learn · Build · Innovate · Inspire</p>
        </div>
      </div>
    </footer>
  )
}
