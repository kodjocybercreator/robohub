/**
 * The ROBOHUB API — one Express app behind one Vercel function.
 *
 * Stage A exposes reads only:
 *   GET /api/health   liveness + database round-trip
 *   GET /api/state    the full application state, redacted for the browser
 *
 * Stage B adds authentication (`server/auth/*`), mounted here under `/api/auth`:
 *   POST /api/auth/login          staff sign-in  { email, password }
 *   POST /api/auth/student-login  student sign-in { universityId, pin }
 *   POST /api/auth/logout         revoke the session, clear the cookie (204)
 *   GET  /api/auth/me             the signed-in identity, or 401
 * Sessions live in `auth_sessions` (apps/db/migrations/0002_auth_sessions.sql),
 * which is deliberately outside the state layer: the cookie carries an opaque
 * 256-bit token, the table stores only its SHA-256 hash, and every authenticated
 * request resolves it through `server/auth/session.ts`. `server/auth/guard.ts` exports
 * `requireAuth` / `requireRole` / `requirePermission` (`can()` from
 * `@/store/permissions`) for the routes that need them.
 *
 * Stage C adds the RPC registry that runs the service layer's existing mutators
 * server-side, guarded by those middleware. Every route answers JSON and never
 * leaks a driver/SQL error to the client.
 */
import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import { createAuthRouter } from './auth/routes'
import { rpcRouter } from './rpc/routes'
import { getPool } from './db'
import { hydrate, toClientState } from './store/state'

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

  app.get(paths('/api/state'), async (_req, res, next) => {
    try {
      const db = await hydrate()
      res.setHeader('Cache-Control', 'no-store')
      res.json(toClientState(db))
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
