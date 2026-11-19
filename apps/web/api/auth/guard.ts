/**
 * Route guards for everything behind authentication (Stage C: the RPC registry).
 *
 * These are the server's re-implementation of what the SPA only *appears* to
 * enforce. `src/store/permissions.ts` hides buttons; these middleware decide
 * whether the request may touch a row. Both must agree, but only this one is
 * authorisation.
 *
 * Usage:
 *
 *   router.post('/sessions/:id/confirm',
 *     requireAuth,                              // 401 unless a live session exists
 *     requirePermission('lecturer.sessions.control'),  // 403 unless the role holds it
 *     handler)
 *
 *   router.get('/admin/users', requireAuth, requireRole('admin', 'super_admin'), handler)
 *
 * `requireRole` and `requirePermission` fail closed: called without
 * `requireAuth` first they still answer 401 (they never assume `req.auth`).
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { Permission } from '@/store/permissions'
import { can } from '@/store/permissions'
import type { Role } from '@/store/types'
import { resolveSession } from './session'

/** The authenticated caller, as attached to `req.auth`. */
export interface AuthIdentity {
  sessionId: string
  userId: string
  role: Role
  /** Set for student sign-in; scopes their own attendance/enrolment reads. */
  studentId?: string
  /** Set when the user has a `lecturers` row; scopes their class sections. */
  lecturerId?: string
  expiresAt: string
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express augmentation is ambient
  namespace Express {
    interface Request {
      /** Populated by `requireAuth` / `attachAuth`; absent otherwise. */
      auth?: AuthIdentity
    }
  }
}

const NOT_SIGNED_IN = { error: 'Not signed in.' } as const
const NOT_PERMITTED = { error: 'Your role does not permit this action.' } as const

/** Resolve the session (renewing it if stale) and mirror it onto `req.auth`. */
async function attach(req: Request, res: Response): Promise<AuthIdentity | null> {
  const session = await resolveSession(req, res)
  if (!session) return null
  const identity: AuthIdentity = {
    sessionId: session.sessionId,
    userId: session.userId,
    role: session.role,
    expiresAt: session.expiresAt,
  }
  if (session.studentId) identity.studentId = session.studentId
  if (session.lecturerId) identity.lecturerId = session.lecturerId
  req.auth = identity
  return identity
}

/**
 * Reject with 401 unless the request carries a live session cookie.
 * The one middleware every Stage C route starts with.
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    const identity = await attach(req, res)
    if (!identity) {
      res.status(401).json(NOT_SIGNED_IN)
      return
    }
    next()
  } catch (error) {
    next(error)
  }
}

/**
 * Attach `req.auth` when a session exists, but never reject.
 *
 * For read paths that are public yet richer when signed in (e.g. `GET /api/state`
 * can stay open until the client is fully cut over), and for handlers that must
 * answer differently for an anonymous caller without 401-ing them.
 */
export const attachAuth: RequestHandler = async (req, res, next) => {
  try {
    await attach(req, res)
    next()
  } catch (error) {
    next(error)
  }
}

/** 403 unless the session's role is one of `roles` (401 when not signed in). */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const identity = req.auth
    if (!identity) {
      res.status(401).json(NOT_SIGNED_IN)
      return
    }
    if (roles.length > 0 && !roles.includes(identity.role)) {
      res.status(403).json(NOT_PERMITTED)
      return
    }
    next()
  }
}

/**
 * 403 unless the session's role holds `permission` in the shared matrix.
 *
 * This is the check Stage C should prefer: roles change, permissions are the
 * contract, and `can()` is already the single source of truth the SPA uses.
 */
export function requirePermission(permission: Permission): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const identity = req.auth
    if (!identity) {
      res.status(401).json(NOT_SIGNED_IN)
      return
    }
    if (!can(identity.role, permission)) {
      res.status(403).json(NOT_PERMITTED)
      return
    }
    next()
  }
}
