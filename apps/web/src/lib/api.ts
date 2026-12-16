/**
 * The browser's transport to the ROBOHUB API.
 *
 * Stage D: the SPA no longer keeps the database in `localStorage`. It reads the
 * whole application state from `GET /api/state` once per page load, then sends
 * only the rows a change touched to `POST /api/state/commit`. Sign-in and the
 * account-credential routes go through `/api/auth/*`; anything that already has
 * a typed method on the server goes through `POST /api/rpc/:method`.
 *
 * Every request is same-origin, so the session cookie (`HttpOnly`) travels with
 * it and no token is ever readable from JavaScript.
 */
import type { Database } from '@/store/db'

/** A failed API call. `message` is safe to show to the user verbatim. */
export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

type Json = Record<string, unknown>

/** One row as the client holds it — camelCase entity keys, no credentials. */
export type Entity = Record<string, unknown>

/** The rows one collection changed in a single edit. */
export interface CollectionChanges {
  inserts: Entity[]
  updates: Entity[]
  deletes: string[]
}

/** What the browser sends to `POST /api/state/commit`. */
export type ChangeSet = Record<string, CollectionChanges>

/* ------------------------------------------------------------------ */
/* Transport                                                          */
/* ------------------------------------------------------------------ */

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...init,
    })
  } catch {
    throw new ApiError('Cannot reach the ROBOHUB server. Check your connection and try again.')
  }

  if (response.status === 204) return null as T

  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }

  if (!response.ok) {
    const carried = body as { error?: unknown } | null
    const message =
      carried && typeof carried.error === 'string'
        ? carried.error
        : `The server answered with ${response.status}.`
    throw new ApiError(message, response.status)
  }

  return body as T
}

function post<T>(path: string, body: Json = {}): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) })
}

/** `GET` a JSON endpoint (`/api/auth/me`, `/api/state`, …). */
export function getJson<T>(path: string): Promise<T> {
  return request<T>(path)
}

/** `POST` a JSON body to an endpoint outside the RPC registry (`/api/auth/*`). */
export function postJson<T>(path: string, body: Json = {}): Promise<T> {
  return post<T>(path, body)
}

/* ------------------------------------------------------------------ */
/* Reads                                                              */
/* ------------------------------------------------------------------ */

/** The whole application state, credentials and template payloads removed. */
export function fetchState(): Promise<Database> {
  return request<Database>('/api/state')
}

/**
 * The state a signed-out page may have: classes and settings, no people.
 *
 * The landing page, the sign-in screens and an invitation link all need some
 * data before there is a session; the roster and the history are not part of it.
 */
export function fetchPublicState(): Promise<Database> {
  return request<Database>('/api/public/state')
}

/**
 * A typed server method from the Stage C registry.
 *
 * These are the writes the server itself validates against the service layer —
 * they are used where a change touches credentials or ownership rules that the
 * browser must not decide (lecturer creation, PIN reset, class sessions).
 */
export async function rpc<T = unknown>(method: string, args: Json = {}): Promise<T> {
  const response = await post<{ ok: boolean; result: T }>(`/api/rpc/${method}`, args)
  return response.result
}

/* ------------------------------------------------------------------ */
/* Writes                                                             */
/* ------------------------------------------------------------------ */

/**
 * Persist the rows that changed between two states.
 *
 * The server re-checks the caller's session and which collections their role may
 * write, ignores any credential column, and applies the rows in one transaction.
 */
export function commitChanges(changes: ChangeSet): Promise<{ inserted: number; updated: number; deleted: number }> {
  return post('/api/state/commit', { changes })
}

/**
 * Rows added, edited or removed between two snapshots.
 *
 * Both sides come from the same JSON, so a stable comparison is enough: a row is
 * new when its id was not present, changed when its serialised form differs, and
 * removed when it is no longer there.
 */
export function diffState(before: Database, after: Database): ChangeSet {
  const changes: ChangeSet = {}
  const previousAll = before as unknown as Record<string, unknown>
  const nextAll = after as unknown as Record<string, unknown>

  for (const key of Object.keys(nextAll)) {
    if (key === 'version') continue
    const next = nextAll[key]

    if (Array.isArray(next)) {
      const previous = Array.isArray(previousAll[key]) ? (previousAll[key] as Entity[]) : []
      const previousById = new Map(previous.map((row) => [String(row.id), row]))
      const seen = new Set<string>()
      const inserts: Entity[] = []
      const updates: Entity[] = []

      for (const row of next as Entity[]) {
        const id = String(row.id)
        seen.add(id)
        const before = previousById.get(id)
        if (!before) inserts.push(row)
        else if (JSON.stringify(before) !== JSON.stringify(row)) updates.push(row)
      }

      const deletes = [...previousById.keys()].filter((id) => !seen.has(id))
      if (inserts.length || updates.length || deletes.length) {
        changes[key] = { inserts, updates, deletes }
      }
      continue
    }

    // The singleton settings row.
    if (next && typeof next === 'object') {
      if (JSON.stringify(previousAll[key]) !== JSON.stringify(next)) {
        changes[key] = { inserts: [], updates: [next as Entity], deletes: [] }
      }
    }
  }

  return changes
}
