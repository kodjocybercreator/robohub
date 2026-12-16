/**
 * Idempotent seed for the ROBOHUB database.
 *
 *   npm run db:seed              seed only when the database is empty
 *   npm run db:seed -- --force   clear the application rows and seed again
 *
 * The data is the application's own `buildSeed()` (`src/store/seed.ts`) — the
 * same class roster, staff accounts, courses and sessions the demo UI ships
 * with. It is written through the same hydrate → diff → persist path the API
 * uses, so a seeded database is exactly what the app itself would have
 * written.
 *
 * The connection string comes from `DATABASE_URL` or the gitignored
 * `.env.local`; this file never contains a secret and never guesses one.
 */
import { readFileSync, readdirSync } from 'node:fs'
import type { Database } from '@/store/db'
import { buildSeed } from '@/store/seed'
import { closePool, query, withTransaction } from '../server/db'
import { COLLECTIONS, SPECS } from '../server/store/schema'
import { hydrate, lockState, persistChanges, type ChangeCounts } from '../server/store/state'

/** `apps/web/scripts/` → `apps/db/migrations/`. */
const MIGRATIONS_DIR = new URL('../../db/migrations/', import.meta.url)

/** `0002_auth_sessions.sql` → 2; anything else is not a migration. */
function migrationVersion(file: string): number | null {
  const match = /^(\d+)_[\w-]+\.sql$/.exec(file)
  return match ? Number(match[1]) : null
}

function migrationFiles(): { file: string; version: number }[] {
  return readdirSync(MIGRATIONS_DIR)
    .map((file) => ({ file, version: migrationVersion(file) }))
    .filter((entry): entry is { file: string; version: number } => entry.version !== null)
    .sort((a, b) => a.version - b.version)
}

/**
 * Mirror of the test loader: `DATABASE_URL` from the process, else the one
 * line of the gitignored `.env.local`. Parsed line-by-line so a value
 * containing `=` is not truncated, and nothing else in the file is executed.
 */
function loadDatabaseUrl(): void {
  if (process.env.DATABASE_URL) return
  try {
    const raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const entry of raw.split(/\r?\n/)) {
      if (!entry.startsWith('DATABASE_URL=')) continue
      process.env.DATABASE_URL = entry.slice('DATABASE_URL='.length).trim()
      return
    }
  } catch {
    /* no local environment file — reported below */
  }
}

/* ------------------------------------------------------------------ */
/* Schema                                                              */
/* ------------------------------------------------------------------ */

async function tableExists(name: string): Promise<boolean> {
  const [row] = await query('SELECT to_regclass($1) AS name', [`public.${name}`])
  return Boolean(row?.name)
}

/**
 * Ensure `0001_init.sql` has been applied — and apply it only when it has not.
 *
 * The check is intentionally conservative: an already-recorded migration is
 * never re-run (the file is not idempotent: plain `CREATE TABLE`/`CREATE
 * INDEX`). A half-applied schema is a human problem, not something to paper
 * over at seed time, so it fails loudly with instructions instead.
 */
async function ensureSchema(): Promise<void> {
  const hasMigrations = await tableExists('schema_migrations')
  const hasSettings = await tableExists('settings')

  if (hasMigrations && hasSettings) {
    const [row] = await query('SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 1) AS applied')
    if (row?.applied === true) return
    throw new Error(
      '[seed] schema exists but migration 0001 is not recorded in schema_migrations. ' +
        'Apply apps/db/migrations by hand; this script will not re-run an applied migration.',
    )
  }

  if (hasMigrations || hasSettings) {
    throw new Error(
      '[seed] database is in a partial schema state (' +
        `${hasMigrations ? 'schema_migrations present' : 'schema_migrations missing'}, ` +
        `${hasSettings ? 'settings present' : 'settings missing'}). ` +
        'Apply apps/db/migrations/0001_init.sql by hand; refusing to guess.',
    )
  }

  console.log('[seed] schema missing — applying migrations/0001_init.sql')
  const sql = readFileSync(new URL('0001_init.sql', MIGRATIONS_DIR), 'utf8')
  // One transaction for the whole file: a failed statement rolls the lot back.
  // `0001_init.sql` has no BEGIN/COMMIT of its own, so the wrapper owns it.
  await withTransaction(async (client) => {
    await client.query(sql)
  })
}

/**
 * Apply every migration that `schema_migrations` does not record yet.
 *
 * The base schema check above only guarantees `0001_init`; later migrations
 * (for example `0002_auth_sessions.sql`, which adds the sign-in table the API
 * needs) must also run, or the API can hydrate state but cannot sign anyone in.
 * Each file records itself in `schema_migrations`, and an applied migration is
 * never re-run — the same rule the repository README states.
 */
async function applyPendingMigrations(): Promise<void> {
  const rows = await query('SELECT version FROM schema_migrations')
  const applied = new Set(rows.map((row) => Number(row.version)))

  for (const { file, version } of migrationFiles()) {
    if (applied.has(version)) continue
    console.log(`[seed] applying migrations/${file}`)
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), 'utf8')
    // One transaction per file, so a failed statement leaves no half-migration.
    await withTransaction(async (client) => {
      await client.query(sql)
    })
  }
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

/** The same state with every collection emptied — the settings row stays. */
function emptyState(state: Database): Database {
  const empty = { ...state } as unknown as Record<string, unknown>
  for (const key of COLLECTIONS) {
    if (SPECS[key].singleton) continue
    empty[key] = []
  }
  return empty as unknown as Database
}

function countNonEmptyCollections(state: Database): string[] {
  return COLLECTIONS.filter((key) => {
    if (SPECS[key].singleton) return false
    return (state[key as keyof Database] as unknown[]).length > 0
  })
}

/**
 * The local model addresses notifications to a virtual role inbox
 * (`userId: 'role:admin'`, see `notificationsFor`), which has no row in
 * `users`; `notifications.user_id` is a foreign key, so the row cannot be
 * stored as-is. Deliver each role-addressed notification to the seeded
 * account that holds the role — the `role` column still routes it to that
 * role's inbox.
 */
function deliverRoleNotifications(state: Database): Database {
  const byRole = new Map<string, string>()
  for (const user of state.users) {
    if (!byRole.has(user.role)) byRole.set(user.role, user.id)
  }
  return {
    ...state,
    notifications: state.notifications.map((notification) => {
      if (!notification.userId.startsWith('role:')) return notification
      const userId = byRole.get(notification.role)
      if (!userId) {
        throw new Error(
          `[seed] notification ${notification.id} is addressed to role "${notification.role}", ` +
            'but the seed has no account with that role.',
        )
      }
      return { ...notification, userId }
    }),
  }
}

function reportCounts(label: string, counts: ChangeCounts): void {
  console.log(
    `[seed] ${label}: ${counts.inserted} inserted, ${counts.updated} updated, ${counts.deleted} deleted`,
  )
}

async function main(): Promise<void> {
  loadDatabaseUrl()
  if (!process.env.DATABASE_URL) {
    throw new Error(
      '[seed] DATABASE_URL is not set. Export it or put it in apps/web/.env.local; ' +
        'no connection string is ever hard-coded here.',
    )
  }

  await ensureSchema()
  await applyPendingMigrations()

  const force = process.argv.includes('--force')

  const [existing] = await query('SELECT count(*)::int AS count FROM users')
  const userCount = Number(existing?.count ?? 0)
  if (userCount > 0 && !force) {
    console.log(
      `[seed] already seeded (${userCount} users) — nothing to do. Pass --force to clear and reseed.`,
    )
    return
  }

  const result = await withTransaction(async (client) => {
    // Same lock every API write takes: no request may hydrate while the seed
    // is mid-flight, and the seed must not undo a concurrent write.
    await lockState(client)

    const before = await hydrate(client)
    const after = deliverRoleNotifications(await buildSeed())

    const populated = countNonEmptyCollections(before)
    if (populated.length > 0 && !force) {
      throw new Error(
        `[seed] database has rows in ${populated.join(', ')} but no users — the schema is not ` +
          'cleanly empty. Pass --force to clear the application rows and seed again.',
      )
    }

    let cleared: ChangeCounts | null = null
    let base = before
    if (populated.length > 0) {
      /*
       * Clearing goes through the diff engine too, so deletes run children-
       * first in foreign-key order. The settings singleton is deliberately
       * kept: hydrate refuses to load without it, and its id is pinned to 1 by
       * a CHECK, so deleting it would leave the table unhydratable until the
       * migration's INSERT ran again. The second pass updates it in place.
       */
      const emptied = emptyState(before)
      cleared = await persistChanges(client, before, emptied)
      base = emptied
    }

    const seeded = await persistChanges(client, base, after)
    return { cleared, seeded }
  })

  if (result.cleared) reportCounts('cleared', result.cleared)
  reportCounts('seeded', result.seeded)

  console.log('[seed] rows now:')
  for (const key of COLLECTIONS) {
    const spec = SPECS[key]
    // Table names come from SPECS (compile-time constants), never from input.
    const [row] = await query(`SELECT count(*)::int AS count FROM ${spec.table}`)
    console.log(`  ${spec.table.padEnd(22)} ${String(row?.count ?? 0).padStart(4)}`)
  }

  const [summary] = await query(
    `SELECT (SELECT count(*)::int FROM students) AS students,
            (SELECT count(*)::int FROM users) AS users,
            (SELECT count(*)::int FROM course_sections) AS sections,
            (SELECT count(*)::int FROM sessions) AS sessions,
            (SELECT count(*)::int FROM attendance_records) AS records`,
  )
  console.log(
    `[seed] done — ${summary?.students ?? 0} students, ${summary?.users ?? 0} users, ` +
      `${summary?.sections ?? 0} sections, ${summary?.sessions ?? 0} sessions, ` +
      `${summary?.records ?? 0} attendance records.`,
  )
}

main()
  .catch((error: unknown) => {
    console.error('[seed] failed:', error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(async () => {
    await closePool()
  })
