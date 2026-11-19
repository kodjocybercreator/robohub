/**
 * Authentication routes (Stage B).
 *
 *   POST /api/auth/login          { email, password }
 *   POST /api/auth/student-login  { universityId, pin }
 *   POST /api/auth/logout         (no body)
 *   GET  /api/auth/me             (session cookie)
 *
 * The sign-in semantics mirror `src/store/AuthProvider.tsx` exactly — same
 * verifier, same normalisation, same generic error copy — because the SPA must
 * behave identically whether it talks to the local store or to this API:
 *
 *   staff   active user by lower(email) + verifySecret(password) → 12 h session
 *   student belongs to the roster, pinSet, active, verifySecret(pin) → 12 h session
 *
 * Nothing derived from a driver or SQL error ever reaches the client: every
 * message here is fixed copy, and unexpected failures go to the app's error
 * middleware (which logs and answers `{ error: 'Internal server error.' }`).
 */
import { Router } from 'express'
import type { Request, Response } from 'express'
import { normaliseIndexNumber } from '@/data/roster'
import { createSecret, isCurrentHash, verifySecret } from '@/store/credentials'
import type { Role } from '@/store/types'
import { query } from '../db'
import {
  rejectIfRateLimited,
  signInLimiter,
} from './rate-limit'
import { clientIp } from './request'
import { issueSession, resolveSession, revokeSession } from './session'
import type { ActiveSession } from './session'

/** Same copy the SPA shows, so a wrong password cannot be fingerprinted. */
const BAD_STAFF_CREDENTIALS = 'Those details do not match an active account.'
const BAD_STUDENT_CREDENTIALS = 'Index number or PIN is incorrect.'

/**
 * A verifier that never matches, used when there is no row to verify against.
 *
 * Without it, an unknown e-mail returns in ~1 ms while a known one takes the
 * full 120 000 PBKDF2 rounds — a free account-existence oracle. Running the
 * decoy through the same code path makes both answers cost the same.
 */
const DECOY_VERIFIER = {
  salt: 'robohub-timing-decoy',
  hash: `pbkdf2$120000$${'0'.repeat(64)}`,
}

/* ------------------------------------------------------------------ */
/* Input handling                                                      */
/* ------------------------------------------------------------------ */

type Body = Record<string, unknown>

function asObject(value: unknown): Body | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Body
}

/** A trimmed string field, or null when absent/not a string/too long. */
function text(body: Body, key: string, maxLength: number): string | null {
  const value = body[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLength) return null
  return trimmed
}

/** Refuse before touching the database: the body is the only untrusted input. */
function badRequest(res: Response, error: string): void {
  res.status(400).json({ error })
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

interface StaffRow {
  id: string
  email: string
  password_hash: string
  password_salt: string
  role: Role
  status: string
  display_name: string
}

interface StudentRow {
  id: string
  user_id: string | null
  university_id: string
  full_name: string
  university_email: string
  pin_hash: string | null
  pin_salt: string | null
  pin_set: boolean
  status: string
}

/**
 * `AuthProvider.signInStaff` resolves a lecturer profile for staff roles; the
 * session carries that id so Stage C can scope "my class sections" without a
 * second query per request.
 */
async function lecturerIdFor(userId: string, role: Role): Promise<string | null> {
  if (role !== 'lecturer' && role !== 'admin' && role !== 'super_admin') return null
  const rows = await query('SELECT id FROM lecturers WHERE user_id = $1 ORDER BY id LIMIT 1', [userId])
  const id = rows[0]?.id
  return typeof id === 'string' ? id : null
}

/** An activated student has a `users` row; their session still keys on the student. */
async function studentIdFor(userId: string): Promise<string | null> {
  const rows = await query('SELECT id FROM students WHERE user_id = $1 ORDER BY id LIMIT 1', [userId])
  const id = rows[0]?.id
  return typeof id === 'string' ? id : null
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

async function login(req: Request, res: Response): Promise<void> {
  if (!rejectIfRateLimited(req, res)) return

  const body = asObject(req.body)
  if (!body) return badRequest(res, 'Request body must be a JSON object.')

  const email = text(body, 'email', 320)
  const supplied = body.password
  if (!email || typeof supplied !== 'string' || !supplied) {
    return badRequest(res, 'Email and password are required.')
  }
  if (supplied.length > 200) return badRequest(res, 'Email or password is too long.')

  const rows = await query(
    `SELECT id, email, password_hash, password_salt, role, status, display_name
       FROM users
      WHERE lower(email) = lower($1)
      LIMIT 1`,
    [email],
  )
  const user = rows[0] as unknown as StaffRow | undefined

  const verified = await verifySecret(
    supplied,
    user ? user.password_salt : DECOY_VERIFIER.salt,
    user ? user.password_hash : DECOY_VERIFIER.hash,
  )

  if (!user || user.status !== 'active' || !verified) {
    signInLimiter.record(clientIp(req))
    res.status(401).json({ error: BAD_STAFF_CREDENTIALS })
    return
  }

  /*
   * Credentials written before v3 were digested with one shared salt. A
   * successful sign-in is the only moment the clear text exists, so that is
   * when they are re-hashed — same rule as the SPA (AuthProvider.signInStaff).
   */
  if (isCurrentHash(user.password_hash)) {
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id])
  } else {
    const upgrade = await createSecret(supplied)
    await query(
      'UPDATE users SET last_login_at = now(), password_hash = $2, password_salt = $3 WHERE id = $1',
      [user.id, upgrade.hash, upgrade.salt],
    )
  }

  const lecturerId = await lecturerIdFor(user.id, user.role)
  const studentId = user.role === 'student' ? await studentIdFor(user.id) : null

  signInLimiter.reset(clientIp(req))
  await issueSession(req, res, { userId: user.id, role: user.role, lecturerId, studentId })

  res.json({
    user: { id: user.id, email: user.email, role: user.role, displayName: user.display_name },
  })
}

async function studentLogin(req: Request, res: Response): Promise<void> {
  if (!rejectIfRateLimited(req, res)) return

  const body = asObject(req.body)
  if (!body) return badRequest(res, 'Request body must be a JSON object.')

  const typed = text(body, 'universityId', 64)
  const pin = text(body, 'pin', 128)
  if (!typed || !pin) return badRequest(res, 'Index number and PIN are required.')

  /*
   * Punctuation must never decide whether a student is recognised:
   * `FCM.41.031.023.25` and `fcm 41 031 023 25` are the same person. The
   * expression matches `normaliseIndexNumber()` and carries an index
   * (students_university_id_normalised_idx, migration 0002).
   */
  const normalised = normaliseIndexNumber(typed)
  if (!normalised) return badRequest(res, 'Index number and PIN are required.')

  const rows = await query(
    `SELECT id, user_id, university_id, full_name, university_email,
            pin_hash, pin_salt, pin_set, status
       FROM students
      WHERE upper(regexp_replace(university_id, '[^A-Za-z0-9]', '', 'g')) = $1
      ORDER BY id
      LIMIT 2`,
    [normalised],
  )

  /*
   * Two rows for one index number would mean signing into whichever happened to
   * sort first. Refuse instead: silent account confusion is worse than an error.
   */
  if (rows.length > 1) {
    console.error('[api] ambiguous index number on sign-in', normalised)
    res.status(409).json({
      error: 'That index number matches more than one student record. Contact your lecturer.',
    })
    return
  }

  const student = rows[0] as unknown as StudentRow | undefined
  const usable = Boolean(student && student.pin_set && student.status === 'active')

  const verified = await verifySecret(
    pin,
    usable && student ? (student.pin_salt ?? undefined) : DECOY_VERIFIER.salt,
    usable && student ? (student.pin_hash ?? undefined) : DECOY_VERIFIER.hash,
  )

  if (!usable || !student || !verified) {
    signInLimiter.record(clientIp(req))
    res.status(401).json({ error: BAD_STUDENT_CREDENTIALS })
    return
  }

  /*
   * Identity: a student who has not activated an account has no `users` row,
   * so `student.userId ?? student.id` is the same resolution the SPA uses
   * (AuthProvider.signInStudent) and what `auth_sessions.user_id` stores.
   */
  const userId = student.user_id ?? student.id

  signInLimiter.reset(clientIp(req))
  await issueSession(req, res, { userId, role: 'student', studentId: student.id })

  res.json({
    student: {
      id: student.id,
      universityId: student.university_id,
      fullName: student.full_name,
      email: student.university_email,
    },
  })
}

async function logout(req: Request, res: Response): Promise<void> {
  // Idempotent by design: no cookie, stale cookie and live cookie all end 204.
  await revokeSession(req, res)
  res.status(204).end()
}

interface Profile {
  displayName: string
  email: string
}

/**
 * The display fields of a session's identity, read live rather than copied into
 * the session row — a renamed student or a changed staff e-mail shows up on the
 * next request, and a deleted identity makes `me` 401 instead of serving a ghost.
 */
async function loadProfile(session: ActiveSession): Promise<Profile | null> {
  if (session.studentId) {
    const rows = await query('SELECT full_name, university_email FROM students WHERE id = $1', [
      session.studentId,
    ])
    const row = rows[0]
    if (row) {
      return { displayName: String(row.full_name), email: String(row.university_email) }
    }
    return null
  }

  const rows = await query('SELECT display_name, email FROM users WHERE id = $1', [session.userId])
  const row = rows[0]
  if (!row) return null
  return { displayName: String(row.display_name), email: String(row.email) }
}

async function me(req: Request, res: Response): Promise<void> {
  const session = await resolveSession(req, res)
  if (!session) {
    res.status(401).json({ error: 'Not signed in.' })
    return
  }

  const profile = await loadProfile(session)
  if (!profile) {
    // The identity behind the token no longer exists — end the session.
    await revokeSession(req, res)
    res.status(401).json({ error: 'Not signed in.' })
    return
  }

  // Mirrors `AuthSession` in src/store/AuthProvider.tsx, which is what the SPA
  // keeps for the signed-in identity.
  res.json({
    session: {
      userId: session.userId,
      role: session.role,
      displayName: profile.displayName,
      email: profile.email,
      ...(session.studentId ? { studentId: session.studentId } : {}),
      ...(session.lecturerId ? { lecturerId: session.lecturerId } : {}),
      expiresAt: session.expiresAt,
    },
  })
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

/**
 * Wraps an async handler so a rejected promise reaches the app's error
 * middleware instead of becoming an unhandled rejection. Express 5 does this
 * itself; being explicit keeps the contract obvious at the route table.
 */
function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: (error?: unknown) => void): void => {
    fn(req, res).catch(next)
  }
}

export function createAuthRouter(): Router {
  const router = Router()

  // A session cookie must never be cached, and neither must the identity it
  // resolves to.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  router.post('/login', handle(login))
  router.post('/student-login', handle(studentLogin))
  router.post('/logout', handle(logout))
  router.get('/me', handle(me))

  return router
}
