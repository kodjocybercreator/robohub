import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  User as UserIcon,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { Badge } from '@/components/ui/Badge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { notificationsFor, markRead, markAllRead } from '@/services/notifications'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/cn'

export interface NavItem {
  label: string
  href: string
  icon: LucideIcon
  /** Match this route exactly rather than as a prefix. */
  end?: boolean
}

interface AppShellProps {
  nav: NavItem[]
  heading: string
  subheading?: string
  actions?: ReactNode
  children: ReactNode
  /** Role label shown next to the user's name. */
  roleLabel: string
}

/**
 * Authenticated application chrome: fixed sidebar on desktop, drawer on
 * mobile, plus the top bar carrying notifications and the account menu.
 */
export function AppShell({ nav, heading, subheading, actions, children, roleLabel }: AppShellProps) {
  const [drawer, setDrawer] = useState(false)
  const [account, setAccount] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const { session, signOut } = useAuth()
  const { db, update, resetDemoData } = useStore()

  const accountRef = useRef<HTMLDivElement>(null)
  const notifRef = useRef<HTMLDivElement>(null)

  const notifications = useMemo(
    () => (session ? notificationsFor(db, session.userId, session.role) : []),
    [db, session],
  )
  const unread = notifications.filter((n) => !n.read).length

  // Close overlays whenever the route changes.
  useEffect(() => {
    setDrawer(false)
    setAccount(false)
    setNotifOpen(false)
  }, [location.pathname])

  // Click-outside and Escape handling for the two popovers.
  useEffect(() => {
    if (!account && !notifOpen) return
    const onDoc = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccount(false)
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccount(false)
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [account, notifOpen])

  function handleSignOut() {
    signOut()
    toast.info('Signed out', 'Your session has ended.')
    navigate('/login', { replace: true })
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center border-b border-white/10 px-5 lg:h-[72px]">
        <Link to="/" aria-label="ROBOHUB home">
          <Logo variant="dark" size="sm" />
        </Link>
      </div>

      <nav aria-label="Dashboard" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-cream/60">
          {roleLabel}
        </p>
        <ul className="space-y-1">
          {nav.map((item) => (
            <li key={item.href}>
              <NavLink
                to={item.href}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-white/10 text-white'
                      : 'text-cream/70 hover:bg-white/6 hover:text-white',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        'absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-brand transition-opacity',
                        isActive ? 'opacity-100' : 'opacity-0',
                      )}
                      aria-hidden="true"
                    />
                    <item.icon className="size-4.5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-white/10 px-4 py-4">
        <DemoBadge compact className="mb-3" />
        <p className="text-[10px] uppercase tracking-[0.16em] text-cream/60">
          Learn · Build · Innovate · Inspire
        </p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-cream-light">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-ink lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-ink/60 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawer(false)}
              aria-hidden="true"
            />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 w-72 bg-ink lg:hidden"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 38 }}
              aria-label="Navigation"
            >
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Close menu"
                className="absolute right-3 top-4 rounded-lg p-2 text-cream/70 hover:bg-white/10 hover:text-white"
              >
                <X className="size-5" />
              </button>
              {sidebar}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Content column */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-line bg-cream-light/95 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:h-[72px]">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-label="Open menu"
              className="rounded-lg p-2 text-ink transition-colors hover:bg-ink/6 lg:hidden"
            >
              <Menu className="size-5" />
            </button>

            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-lg font-extrabold tracking-tight text-ink sm:text-xl">
                {heading}
              </h1>
              {subheading && (
                <p className="hidden truncate text-xs text-muted sm:block">{subheading}</p>
              )}
            </div>

            <DemoBadge className="hidden sm:inline-flex" />

            {actions}

            {/* Notifications */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v)
                  setAccount(false)
                }}
                aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
                aria-expanded={notifOpen}
                className="relative rounded-lg p-2.5 text-ink transition-colors hover:bg-ink/6"
              >
                <Bell className="size-5" aria-hidden="true" />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.98 }}
                    transition={{ duration: 0.18 }}
                    className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-line bg-paper shadow-pop"
                    role="region"
                    aria-label="Notification centre"
                  >
                    <div className="flex items-center justify-between border-b border-line px-4 py-3">
                      <p className="font-display text-sm font-bold text-ink">Notifications</p>
                      <button
                        type="button"
                        onClick={() => {
                          if (!session) return
                          update((d) => markAllRead(d, session.userId, session.role))
                        }}
                        disabled={unread === 0}
                        title={unread === 0 ? 'No unread notifications' : 'Mark every notification as read'}
                        className="text-xs font-semibold text-brand transition-colors hover:text-brand-deep disabled:opacity-40"
                      >
                        Mark all read
                      </button>
                    </div>

                    <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                      {notifications.length === 0 && (
                        <li className="px-4 py-6 text-center text-sm text-muted">
                          Nothing to report yet.
                        </li>
                      )}
                      {notifications.slice(0, 12).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!session) return
                              update((d) => markRead(d, n.id))
                              if (n.href) navigate(n.href)
                              setNotifOpen(false)
                            }}
                            className={cn(
                              'flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-cream-light',
                              !n.read && 'bg-brand-soft/40',
                            )}
                          >
                            <span
                              className={cn(
                                'mt-1.5 size-1.5 shrink-0 rounded-full',
                                n.read ? 'bg-line-strong' : 'bg-brand',
                              )}
                              aria-hidden="true"
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-ink">
                                {n.title}
                              </span>
                              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                                {n.body}
                              </span>
                              <span className="mt-1 block text-[11px] text-muted">
                                {formatRelative(n.createdAt)}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Account menu */}
            <div className="relative" ref={accountRef}>
              <button
                type="button"
                onClick={() => {
                  setAccount((v) => !v)
                  setNotifOpen(false)
                }}
                aria-expanded={account}
                className="relative flex items-center gap-2 rounded-lg py-1.5 pl-1.5 pr-2.5 transition-colors hover:bg-ink/6"
              >
                {/* In-button name hint: keeps the accessible name tied to the
                    visible avatar/initials instead of replacing them. */}
                <span className="sr-only">Account menu</span>
                <span className="flex size-8 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">
                  {(session?.displayName ?? '?')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="hidden max-w-[9rem] truncate text-sm font-semibold text-ink md:block">
                  {session?.displayName}
                </span>
                <ChevronDown className="size-4 text-muted" aria-hidden="true" />
              </button>

              <AnimatePresence>
                {account && (
                  <motion.div
                    initial={{ opacity: 0, y: -8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.98 }}
                    transition={{ duration: 0.18 }}
                    className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-xl border border-line bg-paper shadow-pop"
                    role="menu"
                  >
                    <div className="border-b border-line px-4 py-3">
                      <p className="truncate text-sm font-semibold text-ink">
                        {session?.displayName}
                      </p>
                      <p className="truncate text-xs text-muted">{session?.email}</p>
                      <div className="mt-2">
                        <Badge tone="brand">{roleLabel}</Badge>
                      </div>
                    </div>
                    <div className="p-2">
                      <Link
                        to={`${location.pathname.split('/')[1] ? `/${location.pathname.split('/')[1]}` : ''}/profile`}
                        role="menuitem"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-cream-light"
                      >
                        <UserIcon className="size-4 text-muted" aria-hidden="true" />
                        Profile & security
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (
                            window.confirm(
                              'Reset all demo data to the original sample dataset? This cannot be undone.',
                            )
                          ) {
                            resetDemoData()
                            toast.info('Demo data restored', 'The sample dataset has been reloaded.')
                          }
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-cream-light"
                      >
                        <svg className="size-4 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M3 12a9 9 0 1 0 3-6.7" strokeLinecap="round" />
                          <path d="M3 4v5h5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        Reset demo data
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleSignOut}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-danger transition-colors hover:bg-danger-soft"
                      >
                        <LogOut className="size-4" aria-hidden="true" />
                        Sign out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main id="content" className="px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>

        <footer className="border-t border-line px-4 py-5 text-center text-xs text-muted sm:px-6">
          © {new Date().getFullYear()} ROBOHUB Attendance System · Developed by Team ROBOHUB
        </footer>
      </div>
    </div>
  )
}
