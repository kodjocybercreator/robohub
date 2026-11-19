/**
 * Hydrate the whole application state from Postgres, and write back only what
 * a mutation actually changed.
 *
 * Phase 3 reads/writes state as a unit — the same `Database` shape the local
 * store used — while the service layer in `src/services/*` keeps working
 * unchanged: hydrate → clone → run the existing mutator on the clone → diff →
 * persist the changed rows. Nothing is ever written from a client payload; the
 * server's own hydrated state is the only input to a write.
 */
import type { Database } from '@/store/db'
import { STORAGE_VERSION } from '@/store/db'
import { getPool, type Queryable } from '../db'
import { COLLECTIONS, SPECS, entityToRow, rowToEntity, type CollectionKey, type CollectionSpec, type Row } from './schema'

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

/**
 * Load every collection into one `Database`, in one transaction when a writer
 * holds the state lock (see `lockState`).
 */
export async function hydrate(q: Queryable = getPool()): Promise<Database> {
  const db: Record<string, unknown> = { version: STORAGE_VERSION }
  for (const key of COLLECTIONS) {
    const spec = SPECS[key]
    const where = spec.singleton ? ' WHERE id = 1' : ''
    const { rows } = await q.query(`SELECT ${spec.columns.join(', ')} FROM ${spec.table}${where}`)
    if (spec.singleton) {
      const entity = rows[0] ? rowToEntity(spec, rows[0]) : null
      if (!entity) throw new Error(`[api] ${spec.table} row missing — has migration 0001 been applied?`)
      db[key] = entity
    } else {
      db[key] = rows.map((row) => rowToEntity(spec, row))
    }
  }
  return db as unknown as Database
}

/**
 * Serialise state writers.
 *
 * A write is hydrate → mutate → persist; without a lock, two concurrent
 * requests could hydrate the same rows and the slower one would silently undo
 * the faster one. One transaction-scoped advisory lock per state write makes
 * writers queue instead. Must be called inside a transaction.
 */
export async function lockState(q: Queryable): Promise<void> {
  await q.query("SELECT pg_advisory_xact_lock(hashtext('robohub:state')::bigint)")
}

/**
 * The state a browser is allowed to receive.
 *
 * * credentials never leave the server — sign-in verifies them here;
 * * biometric templates keep their metadata (so "enrolled?" reads still work)
 *   but lose their payload, because matching happens server-side too.
 */
export function toClientState(db: Database): Database {
  return {
    ...db,
    users: db.users.map((user) => ({ ...user, passwordHash: '', passwordSalt: '' })),
    students: db.students.map(({ pinHash: _pinHash, pinSalt: _pinSalt, ...student }) => student),
    biometricTemplates: db.biometricTemplates.map((template) => ({ ...template, payload: '' })),
  }
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface ChangeCounts {
  inserted: number
  updated: number
  deleted: number
}

interface CollectionChange {
  /** Column-keyed rows to insert. */
  inserts: Row[]
  /** Column-keyed rows to update (including the singleton settings row). */
  updates: Row[]
  deletes: string[]
}

/** Canonical, order-insensitive form used to decide whether a row changed. */
function canonical(spec: CollectionSpec, entity: Row): string {
  return JSON.stringify(entityToRow(spec, entity))
}

function diffCollection(spec: CollectionSpec, before: Row[], after: Row[]): CollectionChange {
  const beforeById = new Map(before.map((entity) => [String(entity.id), entity]))
  const afterById = new Map(after.map((entity) => [String(entity.id), entity]))
  const inserts: Row[] = []
  const updates: Row[] = []
  const deletes: string[] = []

  for (const entity of after) {
    const id = String(entity.id)
    const previous = beforeById.get(id)
    if (!previous) {
      inserts.push(entityToRow(spec, entity))
    } else if (canonical(spec, previous) !== canonical(spec, entity)) {
      updates.push(entityToRow(spec, entity))
    }
  }
  for (const [id] of beforeById) {
    if (!afterById.has(id)) deletes.push(id)
  }
  return { inserts, updates, deletes }
}

/* ---- statement builders (identifiers come from SPECS only) ---- */

function param(index: number, column: string, spec: CollectionSpec): string {
  return spec.jsonb?.includes(column) ? `$${index}::jsonb` : `$${index}`
}

function insertSql(spec: CollectionSpec, rowCount: number): string {
  const columns = spec.columns
  const tuples = Array.from(
    { length: rowCount },
    (_, row) => `(${columns.map((column, i) => param(row * columns.length + i + 1, column, spec)).join(', ')})`,
  )
  return `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`
}

function insertParams(spec: CollectionSpec, rows: Row[]): unknown[] {
  return rows.flatMap((row) => spec.columns.map((column) => row[column]))
}

function updateSql(spec: CollectionSpec): string {
  const sets = spec.columns.map((column, i) => `${column} = ${param(i + 2, column, spec)}`).join(', ')
  return `UPDATE ${spec.table} SET ${sets} WHERE id = $1`
}

function upsertSql(spec: CollectionSpec): string {
  const columns = spec.columns
  const values = columns.map((column, i) => param(i + 1, column, spec)).join(', ')
  const sets = columns.map((column) => `${column} = EXCLUDED.${column}`).join(', ')
  return `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${values})
          ON CONFLICT (id) DO UPDATE SET ${sets}`
}

/** Postgres caps a statement at 65535 bind parameters. */
function chunk<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return items.length ? [items] : []
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

/**
 * Persist the difference between two states.
 *
 * Deletes run children-first and inserts/updates parents-first, so foreign keys
 * hold at every statement inside the surrounding transaction. A service that
 * deletes a parent without its children still fails loudly (CASCADE/RESTRICT)
 * rather than drifting silently.
 */
export async function persistChanges(q: Queryable, before: Database, after: Database): Promise<ChangeCounts> {
  const counts: ChangeCounts = { inserted: 0, updated: 0, deleted: 0 }
  const beforeMap = before as unknown as Record<string, unknown>
  const afterMap = after as unknown as Record<string, unknown>
  const changes = new Map<CollectionKey, CollectionChange>()

  for (const key of COLLECTIONS) {
    const spec = SPECS[key]
    if (spec.singleton) {
      const previous = beforeMap[key] as Row
      const next = afterMap[key] as Row
      if (canonical(spec, previous) !== canonical(spec, next)) {
        changes.set(key, { inserts: [], updates: [entityToRow(spec, next)], deletes: [] })
      }
      continue
    }
    changes.set(key, diffCollection(spec, (beforeMap[key] ?? []) as Row[], (afterMap[key] ?? []) as Row[]))
  }

  const parentsFirst = COLLECTIONS
  const childrenFirst = [...COLLECTIONS].reverse()

  /* 1. deletes — children before the parents they point at */
  for (const key of childrenFirst) {
    const change = changes.get(key)
    if (!change?.deletes.length) continue
    const spec = SPECS[key]
    for (const ids of chunk(change.deletes, 1000)) {
      await q.query(`DELETE FROM ${spec.table} WHERE id = ANY($1::text[])`, [ids])
    }
    counts.deleted += change.deletes.length
  }

  /* 2. inserts — parents before the children referencing them */
  for (const key of parentsFirst) {
    const change = changes.get(key)
    if (!change?.inserts.length) continue
    const spec = SPECS[key]
    const maxRows = Math.max(1, Math.min(500, Math.floor(65535 / spec.columns.length)))
    for (const rows of chunk(change.inserts, maxRows)) {
      await q.query(insertSql(spec, rows.length), insertParams(spec, rows))
    }
    counts.inserted += change.inserts.length
  }

  /* 3. updates — parents first too: a row may repoint at a just-inserted FK */
  for (const key of parentsFirst) {
    const change = changes.get(key)
    if (!change?.updates.length) continue
    const spec = SPECS[key]
    if (spec.singleton) {
      const row = change.updates[0]
      await q.query(upsertSql(spec), spec.columns.map((column) => row[column]))
      counts.updated += 1
      continue
    }
    for (const row of change.updates) {
      await q.query(updateSql(spec), [row.id, ...spec.columns.map((column) => row[column])])
    }
    counts.updated += change.updates.length
  }

  return counts
}
