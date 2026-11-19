/**
 * Server-side sessions.
 *
 * The browser holds one opaque cookie (`robohub_session`); the database holds
 * only `sha256(token)`. Nothing else identifies a session, so:
 *   - the token cannot be recovered from a database dump,
 *   - a stolen row cannot be turned back into a cookie,
 *   - rotating the token is just "delete row, insert row".
 *
 * Lifecycle
 *   issue   → POST /api/auth/login | /student-login (see routes.ts)
 *   verify  → resolveSession(), called by every authenticated request
 *   revoke  → POST /api/auth/logout, or a reaper when the row is expired
 *
 * Sliding expiry: a session that is used again gets a fresh 12 h window. To
 * keep that from being a database write on every read, the row (and the cookie
 * `Max-Age`) is only renewed once 5 minutes have passed since `last_seen_at`.
 *
 * No new dependencies: the token comes from WebCrypto (`crypto.getRandomValues`,
 * global since Node 18 — the same primitive `src/store/credentials.ts` uses),
 * and the session cookie is parsed from `req.headers.cookie` by hand.
 */
import type { Request, Response } from 'express'
import type { Role } from '@/store/types'
import { query } from '../db'
import { isProduction } from '../env'
import { clientIp, userAgent } from './request'

/** Cookie name. Changing it signs everybody out — that is the point of a name. */
export const SESSION_COOKIE = 'robohub_session'

/** Lifetime of a session, in seconds (12 h). */
export const SESSION_TTL_SECONDS = 12 * 60 * 60
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000

/** Renew the sliding window only after this long, so reads stay read-mostly. */
const RENEW_AFTER_MS = 5 * 60 * 1000

/** 256 bits of entropy — the token is the only credential the cookie carries. */
const TOKEN_BYTES = 32

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return toHex(bytes)
}

/**
 * A fresh session token: 32 random bytes, base64url so it is cookie- and
 * URL-safe without escaping.
 */
export function createSessionToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTES)
  crypto.getRandomValues(bytes)
  return Buffer.from(bytes).toString('base64url')
}

/** The only form of the token the database ever sees. */
export async function hashSessionToken(token: string): Promise<string> {
  const material = new TextEncoder().encode(token) as Uint8Array<ArrayBuffer>
  const digest = await crypto.subtle.digest('SHA-256', material)
  return toHex(new Uint8Array(digest))
}

/* ------------------------------------------------------------------ */
/* Cookies — parsed and written by hand, no dependency                 */
/* ------------------------------------------------------------------ */

/** `a=1; b=2` → `{ a: '1', b: '2' }`. Malformed pairs are skipped, never thrown. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 1) continue
    const name = part.slice(0, separator).trim()
    if (!name) continue
    const value = part.slice(separator + 1).trim()
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }
  return cookies
}

/** The raw token from the request's cookie header, or null. */
export function readSessionToken(req: Request): string | null {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE]
  return token ? token : null
}

/**
 * `Secure` only on production deployments (`isProduction`); `SameSite=Lax`
 * because the app is same-origin and its links are ordinary navigations.
 * `HttpOnly` is what makes the cookie unreadable to the SPA — session state is
 * fetched from `GET /api/auth/me` instead of parsed out of `document.cookie`.
 */
function attributes(maxAgeSeconds: number): string {
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`]
  if (isProduction) parts.push('Secure')
  return parts.join('; ')
}

export function setSessionCookie(res: Response, token: string): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; ${attributes(SESSION_TTL_SECONDS)}`)
}

export function clearSessionCookie(res: Response): void {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ]
  if (isProduction) parts.push('Secure')
  res.append('Set-Cookie', parts.join('; '))
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/** What a caller claims to be; `issueSession` never trusts it beyond this row. */
export interface SessionIdentity {
  /** `users.id`, or `students.userId ?? students.id` for an activated student. */
  userId: string
  role: Role
  studentId?: string | null
  lecturerId?: string | null
}

/** A verified session, as attached to `req.auth` by `server/auth/guard.ts`. */
export interface ActiveSession extends SessionIdentity {
  sessionId: string
  createdAt: string
  expiresAt: string
}

export interface IssuedSession {
  sessionId: string
  token: string
  expiresAt: string
}

/* ------------------------------------------------------------------ */
/* Issue                                                               */
/* ------------------------------------------------------------------ */

/**
 * Create a session row and hand the browser its cookie.
 *
 * Expired rows are swept here rather than on a schedule: sign-in is the only
 * moment a session write is already happening, and the `expires_at` index makes
 * the sweep a handful of index entries. (`purgeExpiredSessions()` exists for a
 * cron / Stage C worker that wants to run it without a sign-in.)
 */
export async function issueSession(
  req: Request,
  res: Response,
  identity: SessionIdentity,
): Promise<IssuedSession> {
  const token = createSessionToken()
  const tokenHash = await hashSessionToken(token)
  const sessionId = `auth_${randomHex(12)}`

  const rows = await query(
    `INSERT INTO auth_sessions
       (id, user_id, role, student_id, lecturer_id, token_hash, created_at, expires_at, last_seen_at, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, now(), now() + make_interval(secs => $7), now(), $8, $9)
     RETURNING expires_at`,
    [
      sessionId,
      identity.userId,
      identity.role,
      identity.studentId ?? null,
      identity.lecturerId ?? null,
      tokenHash,
      SESSION_TTL_SECONDS,
      clientIp(req),
      userAgent(req),
    ],
  )

  await purgeExpiredSessions()
  setSessionCookie(res, token)

  const expiresAt = rows[0]?.expires_at
  return {
    sessionId,
    token,
    expiresAt: typeof expiresAt === 'string' ? expiresAt : new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  }
}

/* ------------------------------------------------------------------ */
/* Verify                                                              */
/* ------------------------------------------------------------------ */

/**
 * Resolve the request's session cookie, or null.
 *
 * Expiry is decided by the DATABASE clock (`expires_at <= now()`), so a skewed
 * or frozen lambda clock cannot extend a session. An expired row is deleted and
 * the cookie cleared as a side effect — a client never keeps presenting a token
 * the server has already forgotten.
 */
export async function resolveSession(req: Request, res: Response): Promise<ActiveSession | null> {
  const token = readSessionToken(req)
  if (!token) return null

  /*
   * Lookup is on the hash, so an attacker learns nothing from a timing
   * difference: they would have to guess a 256-bit token before the index probe
   * could distinguish "no such row" from "row".
   */
  const tokenHash = await hashSessionToken(token)
  const rows = await query(
    `SELECT id, user_id, role, student_id, lecturer_id, created_at, expires_at, last_seen_at,
            (expires_at <= now()) AS expired
       FROM auth_sessions
      WHERE token_hash = $1`,
    [tokenHash],
  )

  const row = rows[0]
  if (!row) {
    clearSessionCookie(res)
    return null
  }

  if (row.expired === true) {
    await query('DELETE FROM auth_sessions WHERE id = $1', [row.id])
    clearSessionCookie(res)
    return null
  }

  let expiresAt = String(row.expires_at)

  const lastSeen = Date.parse(String(row.last_seen_at))
  if (!Number.isNaN(lastSeen) && Date.now() - lastSeen >= RENEW_AFTER_MS) {
    const renewed = await query(
      `UPDATE auth_sessions
          SET last_seen_at = now(), expires_at = now() + make_interval(secs => $2)
        WHERE id = $1
        RETURNING expires_at`,
      [row.id, SESSION_TTL_SECONDS],
    )
    const next = renewed[0]?.expires_at
    if (typeof next === 'string') {
      expiresAt = next
      // Keep the cookie's own lifetime in step with the row, or the browser
      // would drop a session the server still considers live.
      setSessionCookie(res, token)
    }
  }

  return {
    sessionId: String(row.id),
    userId: String(row.user_id),
    role: row.role as Role,
    studentId: row.student_id == null ? null : String(row.student_id),
    lecturerId: row.lecturer_id == null ? null : String(row.lecturer_id),
    createdAt: String(row.created_at),
    expiresAt,
  }
}

/* ------------------------------------------------------------------ */
/* Revoke                                                              */
/* ------------------------------------------------------------------ */

/** Delete the presented session (if any) and clear the cookie. Idempotent. */
export async function revokeSession(req: Request, res: Response): Promise<void> {
  const token = readSessionToken(req)
  if (token) {
    await query('DELETE FROM auth_sessions WHERE token_hash = $1', [await hashSessionToken(token)])
  }
  clearSessionCookie(res)
}

/** Sign one identity out everywhere — password change, lock-out, DPA erasure. */
export async function revokeSessionsForUser(userId: string): Promise<number> {
  const rows = await query('DELETE FROM auth_sessions WHERE user_id = $1 RETURNING id', [userId])
  return rows.length
}

/** Sweep every expired row. Safe to run at any time from a cron / worker. */
export async function purgeExpiredSessions(): Promise<number> {
  const rows = await query('DELETE FROM auth_sessions WHERE expires_at <= now() RETURNING id')
  return rows.length
}
