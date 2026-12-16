/**
 * Copy the local ROBOHUB database to another PostgreSQL database (for example
 * Neon).
 *
 *   PUSH_DATABASE_URL=postgresql://... bun scripts/db-push.ts
 *   PUSH_DATABASE_URL=postgresql://... bun scripts/db-push.ts --force
 *
 * The source is `DATABASE_URL` from the environment or the gitignored
 * `.env.local`. The target is `PUSH_DATABASE_URL` from the environment or the
 * same `.env.local`. Nothing here hard-codes a connection string.
 *
 * What it does, in order:
 *   1. Applies every pending migration to the target (same files the local
 *      database used, recorded in `schema_migrations`).
 *   2. Refuses a target that already has users, unless `--force` is given.
 *   3. Copies every table through the same hydrate → diff → persist engine the
 *      API uses, so rows are written in foreign-key order and a failure rolls
 *      the whole copy back.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { Pool, type PoolClient } from 'pg'
import type { Database } from '@/store/db'
import { hydrate, lockState, persistChanges } from '../server/store/state'
import { COLLECTIONS, SPECS } from '../server/store/schema'

/** `apps/web/scripts/` → `apps/db/migrations/`. */
const MIGRATIONS_DIR = new URL('../../db/migrations/', import.meta.url)

function loadEnvLine(name: string): string | undefined {
  if (process.env[name]) return process.env[name]
  try {
    const raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const entry of raw.split(/\r?\n/)) {
      if (!entry.startsWith(`${name}=`)) continue
      return entry.slice(name.length + 1).trim()
    }
  } catch {
    /* no local environment file */
  }
  return undefined
}

function migrationFiles(): { file: string; version: number }[] {
  return readdirSync(MIGRATIONS_DIR)
    .map((file) => {
      const match = /^(\d+)_[\w-]+\.sql$/.exec(file)
      return { file, version: match ? Number(match[1]) : null }
    })
    .filter((entry): entry is { file: string; version: number } => entry.version !== null)
    .sort((a, b) => a.version - b.version)
}

async function applyPendingMigrations(client: PoolClient): Promise<void> {
  const [table] = (await client.query("SELECT to_regclass('public.schema_migrations') AS name")).rows
  const applied = new Set<number>()
  if (table?.name) {
    const result = await client.query('SELECT version FROM schema_migrations')
    for (const row of result.rows) applied.add(Number(row.version))
  }
  for (const { file, version } of migrationFiles()) {
    if (applied.has(version)) continue
    console.log(`[push] applying migrations/${file}`)
    const sql = readFileSync(new URL(file, MIGRATIONS_DIR), 'utf8')
    await client.query('BEGIN')
    try {
      await client.query(sql)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  }
}

async function main(): Promise<void> {
  const sourceUrl = loadEnvLine('DATABASE_URL')
  const targetUrl = loadEnvLine('PUSH_DATABASE_URL')
  if (!sourceUrl) throw new Error('[push] DATABASE_URL is not set (environment or apps/web/.env.local).')
  if (!targetUrl) {
    throw new Error(
      '[push] PUSH_DATABASE_URL is not set. Put the Neon connection string in apps/web/.env.local ' +
        'as PUSH_DATABASE_URL=... or export it.',
    )
  }
  if (sourceUrl === targetUrl) throw new Error('[push] source and target are the same database.')

  const force = process.argv.includes('--force')

  const source = new Pool({ connectionString: sourceUrl, max: 1, application_name: 'robohub-push-source' })
  const target = new Pool({ connectionString: targetUrl, max: 1, application_name: 'robohub-push-target' })

  try {
    const targetClient = await target.connect()
    try {
      await applyPendingMigrations(targetClient)

      const before = await hydrate(targetClient)
      const userCount = before.users.length
      if (userCount > 0 && !force) {
        throw new Error(
          `[push] target already has ${userCount} users. Pass --force to replace its contents with the source.`,
        )
      }

      const after = await hydrate(source)

      await targetClient.query('BEGIN')
      try {
        await lockState(targetClient)
        const counts = await persistChanges(targetClient, before, after)
        await targetClient.query('COMMIT')
        console.log(
          `[push] ${counts.inserted} inserted, ${counts.updated} updated, ${counts.deleted} deleted`,
        )
      } catch (error) {
        await targetClient.query('ROLLBACK')
        throw error
      }
    } finally {
      targetClient.release()
    }

    const [summary] = (
      await target.query(
        `SELECT (SELECT count(*)::int FROM students) AS students,
                (SELECT count(*)::int FROM users) AS users,
                (SELECT count(*)::int FROM course_sections) AS sections,
                (SELECT count(*)::int FROM attendance_records) AS records`,
      )
    ).rows
    console.log('[push] rows now (target):')
    for (const key of COLLECTIONS) {
      const spec = SPECS[key]
      const [row] = (await target.query(`SELECT count(*)::int AS count FROM ${spec.table}`)).rows
      console.log(`  ${spec.table.padEnd(22)} ${String(row?.count ?? 0).padStart(5)}`)
    }
    console.log(
      `[push] done — ${summary?.students ?? 0} students, ${summary?.users ?? 0} users, ` +
        `${summary?.sections ?? 0} sections, ${summary?.records ?? 0} attendance records.`,
    )
  } finally {
    await Promise.all([source.end(), target.end()])
  }
}

main().catch((error: unknown) => {
  console.error('[push] failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
