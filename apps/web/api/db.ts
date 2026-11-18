import { Pool, types, type PoolClient } from 'pg'
import { requireEnv } from './env'

/* ------------------------------------------------------------------ */
/* Value mapping — one place, applied at the driver boundary           */
/* ------------------------------------------------------------------ */

/**
 * The application model stores timestamps as ISO-8601 strings and dates as
 * `YYYY-MM-DD`, exactly as the local store did. node-postgres would hand back
 * `Date` objects and `numeric` strings, so every driver value is converted
 * here — after this point, database values are already JSON-safe.
 */
function toIso(value: string): string {
  // pg text form: '2026-11-16 18:11:28.123456+00' — space separator, short offset.
  const normalised = value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')
  const date = new Date(normalised)
  if (Number.isNaN(date.getTime())) throw new Error(`[api] unparsable timestamp: ${value}`)
  return date.toISOString()
}

types.setTypeParser(1184, toIso) // timestamptz -> ISO-8601 string
types.setTypeParser(1082, (value) => value) // date -> 'YYYY-MM-DD'
types.setTypeParser(1700, (value) => Number(value)) // numeric -> number

/* ------------------------------------------------------------------ */
/* Pool                                                                */
/* ------------------------------------------------------------------ */

let pool: Pool | null = null

/**
 * One pooled connection per function instance.
 *
 * `DATABASE_URL` carries `sslmode=verify-full`, which node-postgres honours:
 * the TLS certificate is verified and SASL channel binding is negotiated, so
 * the password never crosses an unverified link.
 */
export function getPool(): Pool {
  if (pool) return pool
  pool = new Pool({
    connectionString: requireEnv('DATABASE_URL'),
    max: 1,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'robohub-api',
  })
  pool.on('error', (error) => console.error('[api] idle postgres client error', error))
  return pool
}

/** Anything a query can run on: the pool itself or a transaction client. */
export interface Queryable {
  query(text: string, values?: readonly unknown[]): PromiseLike<{ rows: Record<string, unknown>[] }>
}

export async function query(text: string, values?: readonly unknown[]): Promise<Record<string, unknown>[]> {
  const result = await getPool().query(text, values as unknown[])
  return result.rows
}

/**
 * Run `fn` inside a transaction: commit on return, roll back on throw.
 *
 * State writes always run through this so a hydrate → mutate → persist cycle
 * is atomic — a crashed RPC must never leave half the database updated.
 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const value = await fn(client)
    await client.query('COMMIT')
    return value
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* connection already broken — the pool will discard it */
    }
    throw error
  } finally {
    client.release()
  }
}

/** Close the pool (tests and local scripts only). */
export async function closePool(): Promise<void> {
  if (!pool) return
  const current = pool
  pool = null
  await current.end()
}
