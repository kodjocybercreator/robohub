/**
 * The ROBOHUB API — one Express app behind one Vercel function.
 *
 * Routes
 *   GET  /api/health                  liveness + database round-trip
 *   GET  /api/state                   full application state (session required)
 *   GET  /api/public/state            class + settings summary for the public pages
 *   POST /api/state/commit            the browser's write path (session required)
 *   POST /api/enrolments/join         one student joins a class from an invite link
 *   POST /api/auth/login              staff sign-in  { email, password }
 *   POST /api/auth/student-login      student sign-in { universityId, pin }
 *   POST /api/auth/activate           first-time student account
 *   POST /api/auth/password           change your own PIN or password
 *   POST /api/auth/logout             revoke the session, clear the cookie (204)
 *   GET  /api/auth/me                 the signed-in identity, or 401
 *   POST /api/rpc/:method             typed server methods (Stage C registry)
 *   GET  /api/cron/maintenance        expired sessions + biometric retention
 *
 * Sessions live in `auth_sessions`; the cookie is `HttpOnly` and carries only an
 * opaque token, of which the table stores a SHA-256 hash.
 *
 * Two rules hold on every route: the server never leaks a driver or SQL message
 * to the client, and authorisation is decided here, never by the browser.
 */
import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import { normaliseIndexNumber } from '@/data/roster'
import { purgeExpiredAttempts } from '@/services/biometrics'
import { ServiceError } from '@/services/core'
import { enrolStudent, resolveInvitation } from '@/services/enrolments'
import { requireAuth } from './auth/guard'
import { rejectIfRateLimited } from './auth/rate-limit'
import { createAuthRouter } from './auth/routes'
import { purgeExpiredSessions } from './auth/session'
import { getPool, withTransaction } from './db'
import { rpcRouter } from './rpc/routes'
import { applyChanges } from './store/commit'
import { toPublicState } from './store/public-state'
import { hydrate, lockState, persistChanges, toClientState } from './store/state'

/**
 * Vercel may hand the function the full path (`/api/health`) or the path with
 * `/api` stripped; registering both keeps the routes correct either way.
 */
function paths(path: string): string[] {
  if (!path.startsWith('/api/')) return [path]
  return [path, path.slice(4) || '/']
}

/**
 * Body reading.
 *
 * Vercel pre-parses JSON bodies onto `req.body`; a plain Node server (tests,
 * local scripts) delivers an unread stream. This handles both and never
 * re-reads a stream the runtime already consumed.
 */
function readJsonBody(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.body !== undefined || req.readableEnded) {
    next()
    return
  }
  let settled = false
  const chunks: Buffer[] = []
  const done = (error?: Error): void => {
    if (settled) return
    settled = true
    next(error)
  }
  req.on('data', (chunk: Buffer) => chunks.push(chunk))
  req.on('error', done)
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8').trim()
    if (!raw) {
      done()
      return
    }
    try {
      req.body = JSON.parse(raw)
      done()
    } catch {
      settled = true
      res.status(400).json({ error: 'Request body is not valid JSON.' })
    }
  })
}

/** A trimmed string field of the request body, or null when unusable. */
function text(body: unknown, key: string, maxLength: number): string | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const value = (body as Record<string, unknown>)[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLength) return null
  return trimmed
}

/** Answer a service refusal: 403 for an ownership refusal, 400 otherwise. */
function serviceRefusal(res: Response, error: ServiceError): void {
  res.status(error.code === 'forbidden' ? 403 : 400).json({ error: error.message })
}

export function createApp(): express.Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(readJsonBody)

  /* ------------------------------- health ------------------------------- */

  app.get(paths('/api/health'), async (_req, res) => {
    const started = Date.now()
    try {
      await getPool().query('SELECT 1 AS ok')
      res.json({ ok: true, db: 'up', latencyMs: Date.now() - started, now: new Date().toISOString() })
    } catch (error) {
      console.error('[api] health check failed', error)
      res.status(503).json({ ok: false, db: 'down' })
    }
  })

  /* -------------------------------- state ------------------------------- */

  // The full state carries names, contact details and the audit trail, so it is
  // only served to a signed-in session. Signed-out pages use the public state.
  app.get(paths('/api/state'), requireAuth, async (_req, res, next) => {
    try {
      const db = await hydrate()
      res.setHeader('Cache-Control', 'no-store')
      res.json(toClientState(db))
    } catch (error) {
      next(error)
    }
  })

  app.get(paths('/api/public/state'), async (_req, res, next) => {
    try {
      const db = await hydrate()
      res.setHeader('Cache-Control', 'no-store')
      res.json(toPublicState(db))
    } catch (error) {
      next(error)
    }
  })

  /* ---------------------------- state writes ---------------------------- */

  // POST /api/state/commit — the browser's write path. Session required; the
  // role decides which collections may be touched (server/store/commit.ts).
  app.post(paths('/api/state/commit'), requireAuth, async (req, res, next) => {
    const identity = req.auth
    if (!identity) {
      res.status(401).json({ error: 'Not signed in.' })
      return
    }
    try {
      const counts = await withTransaction(async (client) => {
        await lockState(client)
        return applyChanges(client, identity, req.body)
      })
      res.json({ ok: true, ...counts })
    } catch (error) {
      if (error instanceof ServiceError) {
        serviceRefusal(res, error)
        return
      }
      next(error)
    }
  })

  /* ----------------------------- enrolment ------------------------------ */

  /**
   * A student who is not signed in joins a class from an invitation link.
   *
   * The index number and full name are compared here against the roster, not in
   * the browser, so the public page never downloads the student list. The link
   * is checked first (a dead link is refused before any lookup), and the
   * enrolment runs through the same service the registry uses for a signed-in
   * student, inside one locked transaction.
   */
  app.post(paths('/api/enrolments/join'), async (req, res, next) => {
    if (!rejectIfRateLimited(req, res)) return

    const token = text(req.body, 'token', 200)
    const typedId = text(req.body, 'universityId', 64)
    const fullName = text(req.body, 'fullName', 160)
    const normalised = typedId ? normaliseIndexNumber(typedId) : ''
    if (!token || !fullName || !normalised) {
      res.status(400).json({ error: 'Index number, full name and link are required.' })
      return
    }

    try {
      const outcome = await withTransaction(async (client) => {
        await lockState(client)
        const before = await hydrate(client)
        // Refuse a revoked, closed or expired link before looking anybody up.
        resolveInvitation(before, token)

        const student = before.students.find(
          (row) => normaliseIndexNumber(row.universityId) === normalised,
        )
        if (!student) throw new ServiceError('We could not find that index number.')
        if (fullName.toLowerCase() !== student.fullName.trim().toLowerCase()) {
          throw new ServiceError('The full name does not match the university record.')
        }

        const draft = structuredClone(before)
        const result = enrolStudent(draft, token, student.id, {
          id: student.userId ?? student.id,
          role: 'student',
          name: student.fullName,
        })
        await persistChanges(client, before, draft)
        return result
      })

      res.json({ ok: true, status: outcome.status, message: outcome.message })
    } catch (error) {
      if (error instanceof ServiceError) {
        serviceRefusal(res, error)
        return
      }
      next(error)
    }
  })

  /* ------------------------------ maintenance --------------------------- */

  /**
   * Scheduled housekeeping: drop expired sessions and apply the biometric
   * retention policy. Vercel Cron calls this with `Authorization: Bearer
   * <CRON_SECRET>`; without the secret the route refuses everything, so an
   * unset variable can never expose the job.
   */
  app.get(paths('/api/cron/maintenance'), async (req, res, next) => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
      res.status(401).json({ error: 'Not authorised.' })
      return
    }
    try {
      const sessions = await purgeExpiredSessions()
      const attempts = await withTransaction(async (client) => {
        await lockState(client)
        const before = await hydrate(client)
        const draft = structuredClone(before)
        const removed = purgeExpiredAttempts(draft, {
          id: 'system',
          role: 'super_admin',
          name: 'Retention policy',
        })
        await persistChanges(client, before, draft)
        return removed
      })
      res.json({ ok: true, sessions, attempts })
    } catch (error) {
      next(error)
    }
  })

  /* -------------------------------- auth -------------------------------- */

  // Mounted through `paths()` like every other route: Vercel may hand the
  // function `/api/auth/login` or `/auth/login`, and both must work.
  app.use(paths('/api/auth'), createAuthRouter())

  /* -------------------------------- rpc --------------------------------- */

  // POST /api/rpc/:method — session required, permission checked per method,
  // one hydrate → mutate → persist transaction per call (see rpc/routes.ts).
  app.use(paths('/api/rpc'), rpcRouter)

  /* ----------------------------- fallthrough ---------------------------- */

  app.use((req, res) => {
    res.status(404).json({ error: `No API route for ${req.method} ${req.path}` })
  })

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- express needs 4 args
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] unhandled route error', error)
    if (res.headersSent) return
    res.status(500).json({ error: 'Internal server error.' })
  })

  return app
}
