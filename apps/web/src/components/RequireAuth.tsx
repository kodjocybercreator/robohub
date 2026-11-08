import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/store/AuthProvider'
import type { Permission } from '@/store/permissions'
import { ForbiddenPage } from '@/features/errors/ForbiddenPage'

interface Props {
  children: ReactNode
  /** Permission required to view this area. */
  permission?: Permission
  /** When set, the session must have one of these roles. */
  roles?: Array<'super_admin' | 'admin' | 'lecturer' | 'student'>
}

/**
 * Route guard.
 *
 * NOTE: this only controls what the interface renders. The Express API must
 * re-check every permission server-side — hiding a button is not
 * authorisation. See docs/BACKEND-DEFERRAL.md.
 */
export function RequireAuth({ children, permission, roles }: Props) {
  const { session, can } = useAuth()
  const location = useLocation()

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (roles && !roles.includes(session.role)) {
    return <ForbiddenPage />
  }

  if (permission && !can(permission)) {
    return <ForbiddenPage />
  }

  return <>{children}</>
}
