/**
 * Stage B integration checks (authentication).
 *
 * Runs against the real schema when a database is reachable (a `DATABASE_URL`,
 * or the gitignored `.env.local`) and skips otherwise, exactly like
 * `state.test.ts` — `npm run verify` stays green offline.
 *
 * Every row this suite writes is a fixture it deletes again:
 *   - a throwaway staff account (only when the seeded demo admin is absent, so
 *     the suite is self-sufficient before `scripts/seed-db.ts` has run),
 *   - a throwaway student with a PIN,
 *   - every `auth_sessions` row created by a sign-in here, tracked by token hash.
 * The student fixture prefers the roster index number `FCM.41.031.023.25` and
 * falls back to its own number of the same shape if the seeder already owns it.
 *
 * Note for a shared database: `npm run db:seed -- --force` diffs the database
 * against `buildSeed()` and deletes anything that is not part of the seed, so a
 * reseed running at the same time as this suite can remove a fixture mid-run.
 * The fixtures are therefore re-asserted in `beforeEach`, which keeps the
 * exposure to a handful of milliseconds rather than the whole file.
 */
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import express, { Router } from 'express'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { normaliseIndexNumber } from '@/data/roster'
import { createSecret } from '@/store/credentials'
import { createApp } from '../app'
import { requireAuth, requirePermission, requireRole } from '../auth/guard'
import { SIGN_IN_RULE, resetSignInLimits } from '../auth/rate-limit'
import { SESSION_COOKIE, SESSION_TTL_SECONDS, hashSessionToken } from '../auth/session'
import { closePool, query } from '../db'

const DB_TIMEOUT = 30_000

function loadDatabaseUrl(): void {
  if (process.env.DATABASE_URL) return
  try {
    const raw = readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
    const line = raw.split(/\r?\n/).find((entry) => entry.startsWith('DATABASE_URL='))
    if (line) process.env.DATABASE_URL = line.slice('DATABASE_URL='.length).trim()
  } catch {
    /* no local environment file — the suite skips instead of failing */
  }
}

loadDatabaseUrl()
const hasDatabase = Boolean(process.env.DATABASE_URL)

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const DEMO_ADMIN_EMAIL = 'admin@robohub.edu.gh'
const DEMO_ADMIN_PASSWORD = 'Admin@123'

const SUITE_ADMIN_ID = 'usr_authsuite_admin'
const SUITE_ADMIN_EMAIL = 'auth-suite-admin@robohub.test'
const SUITE_ADMIN_PASSWORD = 'AuthSuite@12345'

const STUDENT_ID = 'stu_authsuite_student'
const STUDENT_PIN = '246810'
/** The roster number from `src/data/roster.ts`; spelled two ways in the tests. */
const PREFERRED_INDEX = 'FCM.41.031.023.25'
const FALLBACK_INDEXES = ['TST.98.041.023.25', 'TST.97.041.023.25']

interface StaffCredentials {
  email: string
  password: string
}

let staff: StaffCredentials = { email: SUITE_ADMIN_EMAIL, password: SUITE_ADMIN_PASSWORD }
let indexNumber = PREFERRED_INDEX

/** Token hashes of every session this suite created — deleted in `afterAll`. */
const issuedTokenHashes: string[] = []

/**
 * The demo admin the seed ships with, when it is there. The fixture account is
 * the fallback, so this suite works whether or not `scripts/seed-db.ts` has run.
 */
async function ensureStaffAccount(): Promise<void> {
  const demo = await query('SELECT id FROM users WHERE lower(email) = lower($1) LIMIT 1', [
    DEMO_ADMIN_EMAIL,
  ])
  if (demo.length > 0) {
    staff = { email: DEMO_ADMIN_EMAIL, password: DEMO_ADMIN_PASSWORD }
    return
  }

  const verifier = await createSecret(SUITE_ADMIN_PASSWORD, 'auth-suite-admin-salt')
  await query(
    `INSERT INTO users (id, email, password_hash, password_salt, role, status, display_name, created_at)
     VALUES ($1, $2, $3, $4, 'admin', 'active', $5, now())
     ON CONFLICT (id) DO UPDATE
       SET email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash,
           password_salt = EXCLUDED.password_salt,
           role = 'admin',
           status = 'active'`,
    [SUITE_ADMIN_ID, SUITE_ADMIN_EMAIL, verifier.hash, verifier.salt, 'Auth Suite Admin'],
  )
  staff = { email: SUITE_ADMIN_EMAIL, password: SUITE_ADMIN_PASSWORD }
}

/** The id owning an index number when compared the way `normaliseIndexNumber` does. */
async function indexNumberOwner(candidate: string): Promise<string | null> {
  const rows = await query(
    `SELECT id FROM students
      WHERE upper(regexp_replace(university_id, '[^A-Za-z0-9]', '', 'g')) = $1`,
    [normaliseIndexNumber(candidate)],
  )
  const id = rows[0]?.id
  return typeof id === 'string' ? id : null
}

async function ensureStudentAccount(): Promise<void> {
  for (const candidate of [PREFERRED_INDEX, ...FALLBACK_INDEXES]) {
    const owner = await indexNumberOwner(candidate)
    // Someone else's student already owns this number: leave it alone and try
    // the next candidate — this suite never needs to know another fixture's PIN.
    if (owner && owner !== STUDENT_ID) continue

    indexNumber = candidate
    const verifier = await createSecret(STUDENT_PIN, 'auth-suite-student-salt')
    await query(
      `INSERT INTO students (id, user_id, university_id, full_name, university_email,
                             programme, department, level, pin_hash, pin_salt, pin_set,
                             status, photo_url, created_at)
       VALUES ($1, NULL, $2, 'Auth Suite Student', 'auth-suite-student@robohub.test',
               'BSc. Computer Science', 'Computer Science', 400, $3, $4, true,
               'active', NULL, now())
       ON CONFLICT (id) DO UPDATE
         SET university_id = EXCLUDED.university_id,
             pin_hash = EXCLUDED.pin_hash,
             pin_salt = EXCLUDED.pin_salt,
             pin_set = true,
             status = 'active'`,
      [STUDENT_ID, candidate, verifier.hash, verifier.salt],
    )
    return
  }
  throw new Error('auth suite: no free index number to build a student fixture from')
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

function setCookieHeaders(response: Response): string[] {
  const headers = response.headers as unknown as { getSetCookie?: () => string[] }
  const many = headers.getSetCookie?.()
  if (many && many.length > 0) return many
  const single = response.headers.get('set-cookie')
  return single ? [single] : []
}

/** The raw `Set-Cookie` value for the session cookie, if one was sent. */
function sessionCookieHeader(response: Response): string | null {
  return setCookieHeaders(response).find((header) => header.startsWith(`${SESSION_COOKIE}=`)) ?? null
}

/** `robohub_session=<token>` — the pair a browser would echo in `Cookie`. */
function cookiePair(header: string): string {
  return header.split(';')[0]?.trim() ?? ''
}

function cookieToken(header: string): string {
  return cookiePair(header).slice(SESSION_COOKIE.length + 1)
}

interface TrackedCookie {
  header: string
  pair: string
  token: string
}

/** Read the issued cookie and remember its hash so cleanup is exact. */
async function trackSessionCookie(response: Response): Promise<TrackedCookie> {
  const header = sessionCookieHeader(response)
  if (!header) throw new Error('expected the response to set a session cookie')
  const token = cookieToken(header)
  if (!token) throw new Error('expected the session cookie to carry a token')
  const hash = await hashSessionToken(token)
  if (!issuedTokenHashes.includes(hash)) issuedTokenHashes.push(hash)
  return { header, pair: cookiePair(header), token }
}

/**
 * A throwaway app that wires the guards the way Stage C will.
 *
 * `createApp()` deliberately exposes no guarded route yet, so the middleware is
 * exercised on its own: 401 for no session, 403 for the wrong role or a
 * permission the matrix does not grant, 200 when it does.
 */
function createGuardProbe(): express.Express {
  const app = express()
  const router = Router()
  router.get('/any', requireAuth, (req, res) => {
    res.json({ auth: req.auth ?? null })
  })
  router.get('/admin', requireAuth, requireRole('admin', 'super_admin'), (_req, res) => {
    res.json({ ok: true })
  })
  router.get('/lecturer-control', requireAuth, requirePermission('lecturer.sessions.control'), (_req, res) => {
    res.json({ ok: true })
  })
  router.get('/mark-attendance', requireAuth, requirePermission('student.attendance.mark'), (_req, res) => {
    res.json({ ok: true })
  })
  app.use('/probe', router)
  return app
}

describe.skipIf(!hasDatabase)('auth api', () => {
  let server: Server | null = null
  let base = ''
  let probeServer: Server | null = null
  let probeBase = ''

  beforeAll(async () => {
    await ensureStaffAccount()
    await ensureStudentAccount()
  }, DB_TIMEOUT)

  afterAll(async () => {
    server?.close()
    probeServer?.close()
    try {
      if (issuedTokenHashes.length > 0) {
        await query('DELETE FROM auth_sessions WHERE token_hash = ANY($1::text[])', [
          issuedTokenHashes,
        ])
      }
      // Unconditional: both ids are namespaced to this suite, so a delete is a
      // no-op when the fixture was never needed (or a concurrent reseed already
      // removed it).
      await query('DELETE FROM students WHERE id = $1', [STUDENT_ID])
      await query('DELETE FROM users WHERE id = $1', [SUITE_ADMIN_ID])
    } finally {
      await closePool()
    }
  }, DB_TIMEOUT)

  // Each test starts with an empty sign-in budget; only the limiter test fills it.
  //
  // The fixtures are re-asserted here as well, not just in `beforeAll`: the seed
  // script (`scripts/seed-db.ts --force`) diffs the database against `buildSeed()`
  // and deletes every row that is not part of the seed — including a fixture this
  // suite owns. Re-creating immediately before the test that needs it keeps the
  // window in which a concurrent reseed can break the suite as small as possible.
  beforeEach(async () => {
    resetSignInLimits()
    await ensureStaffAccount()
    await ensureStudentAccount()
  }, DB_TIMEOUT)

  async function start(): Promise<string> {
    if (base) return base
    server = createServer(createApp() as never)
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
    const address = server?.address()
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port')
    base = `http://127.0.0.1:${address.port}`
    return base
  }

  async function call(
    path: string,
    options: { method?: string; body?: unknown; cookie?: string } = {},
  ): Promise<Response> {
    const origin = await start()
    const headers: Record<string, string> = {}
    if (options.body !== undefined) headers['content-type'] = 'application/json'
    if (options.cookie) headers.cookie = options.cookie
    return fetch(`${origin}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
  }

  async function json<T>(response: Response): Promise<T> {
    return (await response.json()) as T
  }

  async function startProbe(): Promise<string> {
    if (probeBase) return probeBase
    probeServer = createServer(createGuardProbe() as never)
    await new Promise<void>((resolve) => probeServer?.listen(0, '127.0.0.1', resolve))
    const address = probeServer?.address()
    if (!address || typeof address === 'string') throw new Error('probe server did not bind a TCP port')
    probeBase = `http://127.0.0.1:${address.port}`
    return probeBase
  }

  /* --------------------------- staff sign-in --------------------------- */

  it(
    'signs a staff member in and issues an httpOnly session cookie',
    async () => {
      const response = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email.toUpperCase(), password: staff.password },
      })

      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')

      const body = await json<{
        user: { id: string; email: string; role: string; displayName: string }
        passwordHash?: string
      }>(response)
      expect(body.user.id).toBeTruthy()
      expect(body.user.email.toLowerCase()).toBe(staff.email.toLowerCase())
      expect(['super_admin', 'admin', 'lecturer', 'student']).toContain(body.user.role)
      expect(body.user.displayName.length).toBeGreaterThan(0)

      // nothing credential-shaped may cross the wire
      const raw = JSON.stringify(body)
      expect(raw).not.toContain('passwordHash')
      expect(raw).not.toContain('password_hash')
      expect(raw).not.toContain(staff.password)

      const cookie = await trackSessionCookie(response)
      expect(cookie.header).toContain('HttpOnly')
      expect(cookie.header).toContain('SameSite=Lax')
      expect(cookie.header).toContain('Path=/')
      expect(cookie.header).toContain(`Max-Age=${SESSION_TTL_SECONDS}`)
      // not a production deployment in tests, so the cookie must work over http
      expect(cookie.header).not.toContain('Secure')
      // 256 bits of token, base64url
      expect(cookie.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    },
    DB_TIMEOUT,
  )

  it(
    'answers a wrong password with the generic 401 and no cookie',
    async () => {
      const response = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email, password: `${staff.password}-wrong` },
      })

      expect(response.status).toBe(401)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(await json(response)).toEqual({
        error: 'Those details do not match an active account.',
      })
      expect(sessionCookieHeader(response)).toBeNull()
    },
    DB_TIMEOUT,
  )

  it(
    'gives an unknown e-mail the same generic 401 as a wrong password',
    async () => {
      const response = await call('/api/auth/login', {
        method: 'POST',
        body: { email: `nobody-${Date.now()}@robohub.test`, password: 'irrelevant' },
      })

      expect(response.status).toBe(401)
      expect(await json(response)).toEqual({
        error: 'Those details do not match an active account.',
      })
    },
    DB_TIMEOUT,
  )

  /* -------------------------- student sign-in -------------------------- */

  it(
    'accepts the index number written with dots and with spaces',
    async () => {
      const dotted = indexNumber
      const spaced = indexNumber.toLowerCase().replace(/\./g, ' ')

      const first = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: dotted, pin: STUDENT_PIN },
      })
      expect(first.status).toBe(200)
      const firstBody = await json<{
        student: { id: string; universityId: string; fullName: string; email: string }
      }>(first)
      expect(firstBody.student.id).toBe(STUDENT_ID)
      expect(firstBody.student.universityId).toBe(indexNumber)
      expect(firstBody.student.fullName).toBe('Auth Suite Student')
      expect(firstBody.student.email).toBe('auth-suite-student@robohub.test')
      const dottedCookie = await trackSessionCookie(first)

      const second = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: spaced, pin: STUDENT_PIN },
      })
      expect(second.status).toBe(200)
      const secondBody = await json<{ student: { id: string } }>(second)
      expect(secondBody.student.id).toBe(STUDENT_ID)
      await trackSessionCookie(second)

      // the session really is a student session, scoped to the student row
      const me = await call('/api/auth/me', { cookie: dottedCookie.pair })
      expect(me.status).toBe(200)
      const meBody = await json<{
        session: { role: string; studentId?: string; email: string; displayName: string }
      }>(me)
      expect(meBody.session.role).toBe('student')
      expect(meBody.session.studentId).toBe(STUDENT_ID)
      expect(meBody.session.displayName).toBe('Auth Suite Student')
    },
    DB_TIMEOUT,
  )

  it(
    'answers a wrong PIN with the generic 401',
    async () => {
      const response = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: indexNumber, pin: '999999' },
      })

      expect(response.status).toBe(401)
      expect(await json(response)).toEqual({ error: 'Index number or PIN is incorrect.' })
      expect(sessionCookieHeader(response)).toBeNull()
    },
    DB_TIMEOUT,
  )

  it(
    'answers an unknown index number with the same generic 401',
    async () => {
      const response = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: 'ZZZ.00.000.000.00', pin: STUDENT_PIN },
      })

      expect(response.status).toBe(401)
      expect(await json(response)).toEqual({ error: 'Index number or PIN is incorrect.' })
    },
    DB_TIMEOUT,
  )

  /* ------------------------------ session ------------------------------ */

  it(
    'requires a cookie for /api/auth/me',
    async () => {
      const response = await call('/api/auth/me')
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await json(response)).toEqual({ error: 'Not signed in.' })

      // Vercel may hand the function the path with `/api` stripped; the router is
      // mounted both ways, so the bare form must answer identically.
      const bare = await call('/auth/me')
      expect(bare.status).toBe(401)
      expect(await json(bare)).toEqual({ error: 'Not signed in.' })
    },
    DB_TIMEOUT,
  )

  it(
    'returns the signed-in identity for /api/auth/me',
    async () => {
      const login = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email, password: staff.password },
      })
      expect(login.status).toBe(200)
      const cookie = await trackSessionCookie(login)

      const me = await call('/api/auth/me', { cookie: cookie.pair })
      expect(me.status).toBe(200)
      const body = await json<{
        session: {
          userId: string
          role: string
          displayName: string
          email: string
          expiresAt: string
          lecturerId?: string
        }
      }>(me)
      expect(body.session.userId).toBeTruthy()
      expect(body.session.email.toLowerCase()).toBe(staff.email.toLowerCase())
      expect(body.session.displayName.length).toBeGreaterThan(0)
      expect(Date.parse(body.session.expiresAt)).toBeGreaterThan(Date.now())
    },
    DB_TIMEOUT,
  )

  it(
    'stores only a sha-256 hash of the token',
    async () => {
      const login = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email, password: staff.password },
      })
      const cookie = await trackSessionCookie(login)

      const byHash = await query('SELECT id, user_id FROM auth_sessions WHERE token_hash = $1', [
        await hashSessionToken(cookie.token),
      ])
      expect(byHash).toHaveLength(1)

      const byRawToken = await query('SELECT id FROM auth_sessions WHERE token_hash = $1', [
        cookie.token,
      ])
      expect(byRawToken).toHaveLength(0)
    },
    DB_TIMEOUT,
  )

  it(
    'refuses and reaps an expired session',
    async () => {
      const token = 'auth-suite-expired-session-token'
      const hash = await hashSessionToken(token)
      issuedTokenHashes.push(hash)
      await query(
        `INSERT INTO auth_sessions
           (id, user_id, role, token_hash, created_at, expires_at, last_seen_at)
         VALUES ('auth_authsuite_expired', 'usr_authsuite_ghost', 'admin', $1,
                 now() - interval '2 hours', now() - interval '1 hour', now() - interval '2 hours')`,
        [hash],
      )

      const response = await call('/api/auth/me', { cookie: `${SESSION_COOKIE}=${token}` })
      expect(response.status).toBe(401)

      const rows = await query('SELECT id FROM auth_sessions WHERE token_hash = $1', [hash])
      expect(rows).toHaveLength(0)
    },
    DB_TIMEOUT,
  )

  /* ------------------------------ logout ------------------------------- */

  it(
    'logs out, clears the cookie and revokes the row',
    async () => {
      const login = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email, password: staff.password },
      })
      const cookie = await trackSessionCookie(login)

      const before = await call('/api/auth/me', { cookie: cookie.pair })
      expect(before.status).toBe(200)

      const logout = await call('/api/auth/logout', { method: 'POST', cookie: cookie.pair })
      expect(logout.status).toBe(204)
      expect(await logout.text()).toBe('')

      const cleared = sessionCookieHeader(logout)
      expect(cleared).not.toBeNull()
      expect(cleared).toContain('Max-Age=0')
      expect(cookieToken(cleared ?? '')).toBe('')

      const after = await call('/api/auth/me', { cookie: cookie.pair })
      expect(after.status).toBe(401)
      expect(await json(after)).toEqual({ error: 'Not signed in.' })

      const rows = await query('SELECT id FROM auth_sessions WHERE token_hash = $1', [
        await hashSessionToken(cookie.token),
      ])
      expect(rows).toHaveLength(0)
    },
    DB_TIMEOUT,
  )

  it(
    'treats logout without a session as a no-op 204',
    async () => {
      const response = await call('/api/auth/logout', { method: 'POST' })
      expect(response.status).toBe(204)
      expect(sessionCookieHeader(response)).not.toBeNull()
    },
    DB_TIMEOUT,
  )

  /* ---------------------------- validation ----------------------------- */

  it(
    'rejects a sign-in body that is missing fields',
    async () => {
      const response = await call('/api/auth/login', { method: 'POST', body: {} })
      expect(response.status).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(await json(response)).toEqual({ error: 'Email and password are required.' })
    },
    DB_TIMEOUT,
  )

  it(
    'rejects a sign-in body that is not a JSON object',
    async () => {
      const response = await call('/api/auth/login', { method: 'POST', body: 'not-an-object' })
      expect(response.status).toBe(400)
      expect(await json(response)).toEqual({ error: 'Request body must be a JSON object.' })
    },
    DB_TIMEOUT,
  )

  it(
    'rejects a student sign-in without a PIN',
    async () => {
      const response = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: indexNumber, pin: '' },
      })
      expect(response.status).toBe(400)
      expect(await json(response)).toEqual({ error: 'Index number and PIN are required.' })
    },
    DB_TIMEOUT,
  )

  /* ------------------------------ guards ------------------------------- */

  it(
    'enforces requireAuth, requireRole and requirePermission',
    async () => {
      const origin = await startProbe()

      for (const path of ['/probe/any', '/probe/admin', '/probe/lecturer-control', '/probe/mark-attendance']) {
        const anonymous = await fetch(`${origin}${path}`)
        expect(anonymous.status).toBe(401)
        expect(await json(anonymous)).toEqual({ error: 'Not signed in.' })
      }

      const login = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: indexNumber, pin: STUDENT_PIN },
      })
      expect(login.status).toBe(200)
      const cookie = await trackSessionCookie(login)
      const headers = { cookie: cookie.pair }

      const any = await fetch(`${origin}/probe/any`, { headers })
      expect(any.status).toBe(200)
      const identity = await json<{ auth: { role: string; studentId?: string; userId: string } }>(any)
      expect(identity.auth.role).toBe('student')
      expect(identity.auth.studentId).toBe(STUDENT_ID)
      expect(identity.auth.userId).toBeTruthy()

      const wrongRole = await fetch(`${origin}/probe/admin`, { headers })
      expect(wrongRole.status).toBe(403)
      expect(await json(wrongRole)).toEqual({ error: 'Your role does not permit this action.' })

      const wrongPermission = await fetch(`${origin}/probe/lecturer-control`, { headers })
      expect(wrongPermission.status).toBe(403)

      const rightPermission = await fetch(`${origin}/probe/mark-attendance`, { headers })
      expect(rightPermission.status).toBe(200)
      expect(await json(rightPermission)).toEqual({ ok: true })
    },
    DB_TIMEOUT,
  )

  /* --------------------------- rate limiting --------------------------- */

  it(
    'rate limits repeated sign-in failures per IP',
    async () => {
      resetSignInLimits()

      for (let attempt = 0; attempt < SIGN_IN_RULE.limit; attempt++) {
        const response = await call('/api/auth/login', {
          method: 'POST',
          body: { email: staff.email, password: `wrong-${attempt}` },
        })
        expect(response.status).toBe(401)
      }

      // Out of budget: even correct credentials are refused, before any query.
      const refused = await call('/api/auth/login', {
        method: 'POST',
        body: { email: staff.email, password: staff.password },
      })
      expect(refused.status).toBe(429)
      expect(refused.headers.get('content-type')).toContain('application/json')
      expect(refused.headers.get('retry-after')).toMatch(/^\d+$/)
      const body = await json<{ error: string }>(refused)
      expect(body.error).toContain('Too many sign-in attempts')
      expect(sessionCookieHeader(refused)).toBeNull()

      // The same budget covers the student endpoint: switching route (or account)
      // must not buy a fresh allowance from the same address.
      const studentRefused = await call('/api/auth/student-login', {
        method: 'POST',
        body: { universityId: indexNumber, pin: STUDENT_PIN },
      })
      expect(studentRefused.status).toBe(429)
    },
    DB_TIMEOUT,
  )
})
