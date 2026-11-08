import { Outlet, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppShell, type NavItem } from './AppShell'

interface RoleShellProps {
  nav: NavItem[]
  roleLabel: string
  /** Maps the current path to the page title shown in the top bar. */
  resolve: (pathname: string) => { heading: string; subheading?: string }
  /**
   * Role apps render their own nested <Routes>; fall back to the parent
   * router's <Outlet /> when no children are supplied.
   */
  children?: ReactNode
}

/**
 * Wraps the shared chrome around a nested route tree and derives the page
 * title from the active route, so every screen names itself consistently.
 */
export function RoleShell({ nav, roleLabel, resolve, children }: RoleShellProps) {
  const location = useLocation()
  const { heading, subheading } = resolve(location.pathname)

  return (
    <AppShell nav={nav} heading={heading} subheading={subheading} roleLabel={roleLabel}>
      {children ?? <Outlet />}
    </AppShell>
  )
}

/** First path segment after the role prefix, e.g. `/lecturer/classes/x` → `classes`. */
export function sectionOf(pathname: string): string {
  return pathname.split('/')[2] ?? ''
}
