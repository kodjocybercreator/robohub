/**
 * Stage C integration checks — the RPC registry.
 *
 * Runs against the real schema when a database is reachable (a `DATABASE_URL`,
 * or the gitignored `.env.local`) and skips otherwise, exactly like
 * `state.test.ts` and `auth.test.ts`, so `npm run verify` stays green offline.
 *
 * The suite mounts the routers itself (`createAuthRouter()` + `rpcRouter`)
 * because `createApp()` does not expose `/api/rpc` yet — the parent agent mounts
 * `app.use(paths('/api/rpc'), rpcRouter)` in `server/app.ts`. Everything else is
 * the real stack: real Express, real Postgres, the real service layer.
 *
 * It signs in with the seeded demo accounts (`npm run db:seed`):
 *   admin@robohub.edu.gh / Admin@123
 *   k.asante@robohub.edu.gh / Lecturer@123
 *   a.boateng@robohub.edu.gh / Lecturer@123
 *
 * Nothing here leaves the database changed:
 *   - every session cookie it issues is tracked and its `auth_sessions` row is
 *     deleted in `afterAll`;
 *   - the settings write is restored to its original value (and force-restored
 *     by a plain UPDATE in `finally` if an assertion fails mid-test);
 *   - the invitation it creates is deleted, along with the interface's own
 *     `audit_log` rows — the trail is evidence of what the test did, not data
 *     the demo database wants to keep.
 */
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuthRouter } from '../auth/routes'
import { SESSION_COOKIE, hashSessionToken } from '../auth/session'
import { closePool, query } from '../db'
import { rpcRouter } from '../rpc/routes'

/**
 * Budget per test, not an expected duration.
 *
 * Every RPC call is a hydrate → mutate → persist cycle: one round trip per
 * collection (twenty of them), plus the transaction frame, the state lock and
 * whatever rows the mutation writes. Against a local Postgres that is
 * milliseconds; against the demo database — a pooled Neon endpoint in another
 * region — each round trip is a few hundred milliseconds, so a *single* write
 * takes several seconds and a test with two writes takes longer still. The
 * generous ceiling keeps the suite honest on a slow link without hiding a
 * genuine hang (nothing here should ever take a minute and a half).
 */
const DB_TIMEOUT = 90_000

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
/* Demo accounts this suite drives                                     */
/* ------------------------------------------------------------------ */

const ADMIN = { email: 'admin@robohub.edu.gh', password: 'Admin@123' }
const LECTURER = { email: 'k.asante@robohub.edu.gh', password: 'Lecturer@123' }
/** Owns a class that has no active invitation, so `enrolments.invite` can run. */
const INVITING_LECTURER = { email: 'a.boateng@robohub.edu.gh', password: 'Lecturer@123' }

describe.skipIf(!hasDatabase)('rpc api', () => {
  let server: Server | null = null
  let base = ''
  /** `sha256(token)` of every session this suite created — deleted in `afterAll`. */
  const issuedTokenHashes: string[] = []
  let adminCookie = ''
  let lecturerCookie = ''
  let invitingCookie = ''

  /* ------------------------------- HTTP ------------------------------- */

  function setCookieHeaders(response: Response): string[] {
    const headers = response.headers as unknown as { getSetCookie?: () => string[] }
    const many = headers.getSetCookie?.()
    if (many && many.length > 0) return many
    const single = response.headers.get('set-cookie')
    return single ? [single] : []
  }

  function sessionCookieHeader(response: Response): string | null {
    return (
      setCookieHeaders(response).find((header) => header.startsWith(`${SESSION_COOKIE}=`)) ?? null
    )
  }

  async function start(): Promise<string> {
    if (base) return base
    const app = express()
    // `createApp()` parses bodies with its own middleware; the test app mounts
    // the same two routers behind Express' built-in JSON parser instead.
    app.use(express.json())
    app.use('/api/auth', createAuthRouter())
    app.use('/api/rpc', rpcRouter)
    server = createServer(app)
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
    const address = server?.address()
    if (!address || typeof address === 'string') {
      throw new Error('rpc suite: test server did not bind a TCP port')
    }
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

  /** POST one RPC method. */
  async function rpc(method: string, body: unknown, cookie?: string): Promise<Response> {
    return call(`/api/rpc/${method}`, { method: 'POST', body, cookie })
  }

  async function json<T>(response: Response): Promise<T> {
    return (await response.json()) as T
  }

  /** Sign in through the real endpoint and return the `Cookie` pair. */
  async function signIn(account: { email: string; password: string }): Promise<string> {
    const response = await call('/api/auth/login', { method: 'POST', body: account })
    if (response.status !== 200) {
      throw new Error(
        `rpc suite: ${account.email} could not sign in (${response.status}). ` +
          'This suite drives the seeded demo database — run `npm run db:seed` first.',
      )
    }
    const header = sessionCookieHeader(response)
    if (!header) throw new Error('rpc suite: sign-in did not set a session cookie')
    const pair = header.split(';')[0]?.trim() ?? ''
    const token = pair.slice(SESSION_COOKIE.length + 1)
    if (!token) throw new Error('rpc suite: session cookie carried no token')
    issuedTokenHashes.push(await hashSessionToken(token))
    return pair
  }

  /* ----------------------------- DB helpers ---------------------------- */

  async function auditIds(): Promise<Set<string>> {
    const rows = await query('SELECT id FROM audit_log')
    return new Set(rows.map((row) => String(row.id)))
  }

  /** Delete only the trail rows this suite caused (never another writer's). */
  async function removeAuditSince(before: Set<string>, entityIds: string[]): Promise<void> {
    const rows = await query('SELECT id FROM audit_log')
    const fresh = rows.map((row) => String(row.id)).filter((id) => !before.has(id))
    if (fresh.length === 0) return
    await query('DELETE FROM audit_log WHERE id = ANY($1::text[]) AND entity_id = ANY($2::text[])', [
      fresh,
      entityIds,
    ])
  }

  beforeAll(async () => {
    await start()
    adminCookie = await signIn(ADMIN)
    lecturerCookie = await signIn(LECTURER)
    invitingCookie = await signIn(INVITING_LECTURER)
  }, DB_TIMEOUT)

  afterAll(async () => {
    server?.close()
    try {
      if (issuedTokenHashes.length > 0) {
        await query('DELETE FROM auth_sessions WHERE token_hash = ANY($1::text[])', [
          issuedTokenHashes,
        ])
      }
    } finally {
      await closePool()
    }
  }, DB_TIMEOUT)

  /* ------------------------------------------------------------------ */
  /* Gateway checks                                                      */
  /* ------------------------------------------------------------------ */

  it(
    'answers 401 without a session cookie',
    async () => {
      const response = await rpc('admin.settingsUpdate', { institutionTagline: 'nope' })
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await json(response)).toEqual({ error: 'Not signed in.' })
    },
    DB_TIMEOUT,
  )

  it(
    'answers 404 for a method that is not registered',
    async () => {
      const response = await rpc('admin.definitelyNotAMethod', {}, adminCookie)
      expect(response.status).toBe(404)
      expect(await json(response)).toEqual({ error: 'Unknown RPC method.' })
    },
    DB_TIMEOUT,
  )

  it(
    'answers 403 when the role does not hold the method permission',
    async () => {
      const [before] = await query('SELECT institution_tagline FROM settings WHERE id = 1')

      // The caller cannot smuggle an actor in the argument object either: the
      // permission gate runs before the handler ever looks at the body.
      const response = await rpc(
        'admin.settingsUpdate',
        { institutionTagline: 'lecturer was here', actor: { role: 'super_admin' } },
        lecturerCookie,
      )
      expect(response.status).toBe(403)
      expect(await json(response)).toEqual({ error: 'Your role does not permit this action.' })

      const [after] = await query('SELECT institution_tagline FROM settings WHERE id = 1')
      expect(after?.institution_tagline).toBe(before?.institution_tagline)
    },
    DB_TIMEOUT,
  )

  it(
    'answers 403 when a lecturer reaches for another lecturer’s class',
    async () => {
      const others = await query(
        `SELECT s.id
           FROM course_sections s
          WHERE s.lecturer_id <> (SELECT id FROM lecturers WHERE lower(email) = lower($1) LIMIT 1)
          ORDER BY s.id
          LIMIT 1`,
        [LECTURER.email],
      )
      const sectionId = others[0]?.id
      if (typeof sectionId !== 'string') return

      const [before] = await query('SELECT count(*)::int AS count FROM invitations')
      const response = await rpc('enrolments.invite', { sectionId, deadlineDays: 7 }, lecturerCookie)

      expect(response.status).toBe(403)
      expect(await json(response)).toEqual({ error: 'You can only manage your own classes.' })

      const [after] = await query('SELECT count(*)::int AS count FROM invitations')
      expect(after?.count).toBe(before?.count)
    },
    DB_TIMEOUT,
  )

  it(
    'answers 400 for arguments the method does not accept',
    async () => {
      const [before] = await query("SELECT biometric FROM settings WHERE id = 1")

      const wrongType = await rpc('admin.biometricUpdate', { minSimilarity: 'high' }, adminCookie)
      expect(wrongType.status).toBe(400)
      expect(await json(wrongType)).toEqual({
        error: 'Similarity threshold must be a whole number.',
      })

      const unknownKey = await rpc('admin.biometricUpdate', { biometric: {} }, adminCookie)
      expect(unknownKey.status).toBe(400)
      expect(await json(unknownKey)).toEqual({ error: 'Unknown biometric setting "biometric".' })

      const [after] = await query("SELECT biometric FROM settings WHERE id = 1")
      expect(after?.biometric).toEqual(before?.biometric)
    },
    DB_TIMEOUT,
  )

  /* ------------------------------------------------------------------ */
  /* End-to-end writes                                                   */
  /* ------------------------------------------------------------------ */

  it(
    'lets an administrator update a setting, and restores it',
    async () => {
      const [before] = await query('SELECT institution_tagline FROM settings WHERE id = 1')
      const original = typeof before?.institution_tagline === 'string' ? before.institution_tagline : ''
      const marker = `rpc-suite-${Date.now()}`
      const trailBefore = await auditIds()

      try {
        const write = await rpc('admin.settingsUpdate', { institutionTagline: marker }, adminCookie)
        expect(write.status).toBe(200)
        const body = await json<{ ok: boolean; result: { institutionTagline: string } }>(write)
        expect(body.ok).toBe(true)
        expect(body.result.institutionTagline).toBe(marker)

        // Real row, not a response echo.
        const [persisted] = await query('SELECT institution_tagline FROM settings WHERE id = 1')
        expect(persisted?.institution_tagline).toBe(marker)

        // The mutation ran inside a transaction: an audit row landed with it.
        const trail = await query(
          "SELECT id FROM audit_log WHERE entity = 'system_settings' AND actor_id = (SELECT id FROM users WHERE lower(email) = lower($1))",
          [ADMIN.email],
        )
        expect(trail.length).toBeGreaterThan(0)
      } finally {
        if (original !== marker) {
          const restore = await rpc(
            'admin.settingsUpdate',
            { institutionTagline: original },
            adminCookie,
          )
          if (restore.status !== 200) {
            // Never leave the demo database mutated because an assertion threw.
            await query('UPDATE settings SET institution_tagline = $1 WHERE id = 1', [original])
          }
        }
        await removeAuditSince(trailBefore, ['global'])
      }

      const [after] = await query('SELECT institution_tagline FROM settings WHERE id = 1')
      expect(after?.institution_tagline).toBe(original)
    },
    DB_TIMEOUT,
  )

  it(
    'lets a lecturer mint an enrolment link, and removes it again',
    async () => {
      const candidates = await query(
        `SELECT s.id
           FROM course_sections s
           JOIN lecturers l ON l.id = s.lecturer_id
           JOIN users u ON u.id = l.user_id
          WHERE lower(u.email) = lower($1)
            AND NOT EXISTS (
              SELECT 1 FROM invitations i
               WHERE i.course_section_id = s.id AND i.is_active AND i.revoked_at IS NULL
            )
          ORDER BY s.id
          LIMIT 1`,
        [INVITING_LECTURER.email],
      )
      const sectionId = candidates[0]?.id
      if (typeof sectionId !== 'string') return

      const trailBefore = await auditIds()
      let invitationId: string | null = null

      try {
        const write = await rpc('enrolments.invite', { sectionId, deadlineDays: 7 }, invitingCookie)
        expect(write.status).toBe(200)
        const body = await json<{
          ok: boolean
          result: { id: string; courseSectionId: string; token: string; isActive: boolean }
        }>(write)
        expect(body.ok).toBe(true)
        expect(body.result.courseSectionId).toBe(sectionId)
        expect(body.result.isActive).toBe(true)
        // 48 random bytes, hex-encoded — not guessable, not enumerable.
        expect(body.result.token).toMatch(/^[a-f0-9]{96}$/)
        invitationId = body.result.id

        const [persisted] = await query(
          'SELECT course_section_id, token, is_active FROM invitations WHERE id = $1',
          [invitationId],
        )
        expect(persisted?.course_section_id).toBe(sectionId)
        expect(persisted?.token).toBe(body.result.token)
        expect(persisted?.is_active).toBe(true)
      } finally {
        if (invitationId) {
          await query('DELETE FROM invitations WHERE id = $1', [invitationId])
          await removeAuditSince(trailBefore, [invitationId])
        }
      }

      if (invitationId) {
        const rows = await query('SELECT id FROM invitations WHERE id = $1', [invitationId])
        expect(rows).toHaveLength(0)
      }
    },
    DB_TIMEOUT,
  )

  /* ------------------------------------------------------------------ */
  /* Rollback                                                            */
  /* ------------------------------------------------------------------ */

  it(
    'rolls the whole draft back when the database rejects a write',
    async () => {
      const [section] = await query('SELECT id, lecturer_id FROM course_sections ORDER BY id LIMIT 1')
      const sectionId = section?.id
      const originalLecturer = section?.lecturer_id as string | undefined
      if (typeof sectionId !== 'string' || typeof originalLecturer !== 'string') return

      const trailBefore = await auditIds()

      /*
       * `updateSection` accepts any lecturer id (it does not look it up), so the
       * draft is fully mutated — section repointed *and* an audit row appended —
       * before `persistChanges` hits the `course_sections.lecturer_id` foreign
       * key. The transaction must undo both: the row stays as it was and the
       * audit trail keeps no record of a change that never happened.
       */
      const response = await rpc(
        'classes.sectionUpdate',
        { sectionId, lecturerId: 'lec_rpc_suite_missing' },
        adminCookie,
      )

      expect(response.status).toBe(500)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(await json(response)).toEqual({ error: 'Internal server error.' })

      const [after] = await query('SELECT lecturer_id FROM course_sections WHERE id = $1', [sectionId])
      expect(after?.lecturer_id).toBe(originalLecturer)

      const fresh = [...(await auditIds())].filter((id) => !trailBefore.has(id))
      expect(fresh).toEqual([])
    },
    DB_TIMEOUT,
  )
})
