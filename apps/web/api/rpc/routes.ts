/**
 * Stage C — the RPC transport.
 *
 *   POST /api/rpc/:method        body: one JSON object of method arguments
 *
 * Responses
 *   200  { ok: true, result }                    `result` is null for void methods
 *   400  { error: 'human readable' }             bad arguments, or the service refused
 *   401  { error: 'Not signed in.' }             no live session cookie
 *   403  { error: 'human readable' }             role/permission/ownership refusal
 *   404  { error: 'Unknown RPC method.' }        no such entry in the registry
 *   500  { error: 'Internal server error.' }     logged server-side; never SQL/driver text
 *
 * Who may call what is decided here and in `./registry.ts` — never by the
 * browser. `requireAuth` resolves the session cookie and attaches `req.auth`;
 * the registry entry's `roles` / `permission` are then enforced by the same
 * middleware the rest of the API uses (`requireRole`, `requirePermission`).
 *
 * Write semantics: one transaction per call, and one state lock across it —
 *
 *   BEGIN
 *     pg_advisory_xact_lock('robohub:state')   ← writers queue, nobody undoes anybody
 *     hydrate()                                ← the server's own state, not the client's
 *     draft = structuredClone(state)
 *     run(draft, args, actor)                  ← the service mutator
 *     persistChanges(client, state, draft)     ← only the rows that actually changed
 *   COMMIT                                       (any throw rolls the whole thing back)
 *
 * A read-only method needs no special casing: an unchanged draft diffs to zero
 * rows, so `persistChanges` writes nothing and the transaction still gives the
 * handler a consistent snapshot.
 *
 * To add a method: add the entry in `./registry.ts`; nothing in this file
 * changes. To expose the router, mount it where `createApp()` mounts the others:
 *
 *   app.use(paths('/api/rpc'), rpcRouter)
 */
import { Router } from 'express'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { Actor } from '@/services/core'
import { ServiceError } from '@/services/core'
import { can } from '@/store/permissions'
import type { AuthIdentity } from '../auth/guard'
import { requireAuth, requirePermission, requireRole } from '../auth/guard'
import { query, withTransaction } from '../db'
import { hydrate, lockState, persistChanges } from '../store/state'
import { RPC_METHODS, isAuthorisationRefusal } from './registry'

/* ------------------------------------------------------------------ */
/* The caller                                                          */
/* ------------------------------------------------------------------ */

/**
 * The audit actor for this request.
 *
 * `req.auth` carries ids and a role; the services record a display name in the
 * audit trail, so it is read live from the server's own tables. The client
 * never supplies any part of this.
 */
async function actorFor(identity: AuthIdentity): Promise<Actor> {
  const fallback = identity.userId
  if (identity.studentId) {
    const rows = await query('SELECT full_name FROM students WHERE id = $1', [identity.studentId])
    const name = rows[0]?.full_name
    return {
      id: identity.userId,
      role: identity.role,
      name: typeof name === 'string' && name ? name : fallback,
    }
  }
  const rows = await query('SELECT display_name FROM users WHERE id = $1', [identity.userId])
  const name = rows[0]?.display_name
  return {
    id: identity.userId,
    role: identity.role,
    name: typeof name === 'string' && name ? name : fallback,
  }
}

/* ------------------------------------------------------------------ */
/* Response hygiene                                                    */
/* ------------------------------------------------------------------ */

/**
 * Strip credential/biometric fields from a service return value.
 *
 * Several mutators return the whole entity they touched (e.g. `updateStudent`
 * hands back the student including its PIN verifier). The browser may have the
 * profile, never the verifier — same rule `toClientState` applies to reads.
 */
const SECRET_FIELDS = new Set(['pinHash', 'pinSalt', 'passwordHash', 'passwordSalt', 'payload'])

function sanitise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitise)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELDS.has(key)) continue
      out[key] = sanitise(entry)
    }
    return out
  }
  return value
}

/* ------------------------------------------------------------------ */
/* Per-method guards                                                   */
/* ------------------------------------------------------------------ */

/**
 * Run the registry entry's guards in order, stopping at the first refusal.
 *
 * Only `requireRole` / `requirePermission` are pushed here; both are synchronous
 * and never throw, so the callback chain needs no promise plumbing.
 */
function runGuards(
  guards: RequestHandler[],
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  let index = 0
  const step = (error?: unknown): void => {
    if (error) {
      next(error)
      return
    }
    const guard = guards[index]
    index += 1
    if (!guard) {
      next()
      return
    }
    guard(req, res, step)
  }
  step()
}

/**
 * 404 for an unknown method, then the entry's role/permission checks.
 *
 * The permission comes from the registry, which is server code — a client
 * cannot claim it, and `can()` is the same matrix the SPA renders from.
 */
function authoriseMethod(req: Request, res: Response, next: NextFunction): void {
  const method = String(req.params.method ?? '')
  const entry = RPC_METHODS[method]
  if (!entry) {
    res.status(404).json({ error: 'Unknown RPC method.' })
    return
  }

  const guards: RequestHandler[] = []
  if (entry.roles && entry.roles.length > 0) guards.push(requireRole(...entry.roles))
  if (entry.permission) guards.push(requirePermission(entry.permission))

  // Belt and braces: the two guards above already answer 403, but if a future
  // entry carries neither, the matrix is still consulted for every declared
  // permission on every call.
  if (entry.permission && req.auth && !can(req.auth.role, entry.permission)) {
    res.status(403).json({ error: 'Your role does not permit this action.' })
    return
  }

  runGuards(guards, req, res, next)
}

/* ------------------------------------------------------------------ */
/* The handler                                                         */
/* ------------------------------------------------------------------ */

async function handleMethod(req: Request, res: Response): Promise<void> {
  const identity = req.auth
  if (!identity) {
    res.status(401).json({ error: 'Not signed in.' })
    return
  }

  const method = String(req.params.method ?? '')
  const entry = RPC_METHODS[method]
  if (!entry) {
    res.status(404).json({ error: 'Unknown RPC method.' })
    return
  }

  try {
    const actor = await actorFor(identity)

    const result = await withTransaction(async (client) => {
      await lockState(client)
      const before = await hydrate(client)
      const draft = structuredClone(before)
      const value = await entry.run(draft, req.body, actor)
      await persistChanges(client, before, draft)
      return value
    })

    res.json({ ok: true, result: sanitise(result) ?? null })
  } catch (error) {
    if (error instanceof ServiceError) {
      // Refusals caused by who is asking answer 403; everything else the
      // service rejects is a 400 with its (already human) message.
      res
        .status(isAuthorisationRefusal(error) ? 403 : 400)
        .json({ error: error.message })
      return
    }
    // Never echo a driver/SQL message: those carry table, column and constraint
    // names, and the operator only needs them in the log.
    console.error(`[api] rpc ${method} failed`, error)
    res.status(500).json({ error: 'Internal server error.' })
  }
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

export const rpcRouter = Router()

// A mutation response is per-user and must never be cached by a proxy.
rpcRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

rpcRouter.post('/:method', requireAuth, authoriseMethod, (req, res, next) => {
  handleMethod(req, res).catch(next)
})
