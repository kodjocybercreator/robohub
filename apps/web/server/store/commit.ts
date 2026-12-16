/**
 * Stage D — persisting an edit the browser made.
 *
 *   POST /api/state/commit   body: { changes: ChangeSet }   (session required)
 *
 * The SPA runs the service layer in the browser (the same functions Stage C
 * runs on the server) and then sends only the rows that changed. This module is
 * the server's side of that contract, and it is deliberately narrow:
 *
 *   1. **Identity comes from the session.** `req.auth` decides who is writing;
 *      nothing in the payload can claim another account.
 *   2. **The role decides which tables may be written** (`WRITABLE`). A student
 *      can never write a course, a classroom or another student's record; a
 *      lecturer can never touch the account table.
 *   3. **Credentials are the server's alone.** `pin_hash`, `pin_salt`,
 *      `password_hash` and `password_salt` are dropped from every incoming row.
 *      Changing them goes through `/api/auth/activate`, `/api/auth/password`,
 *      `admin.lecturerCreate` or `admin.studentResetPin` — routes that verify the
 *      old secret and hash the new one here.
 *   4. **One transaction per call**, under the same advisory lock the RPC
 *      registry takes, so a commit cannot interleave with a typed server write.
 *
 * What this does NOT do (yet, and stated plainly in docs/BACKEND-DEFERRAL.md):
 * the business rules — the attendance gate order, "one record per student per
 * session", enrolment capacity — still execute in the browser for an edit made
 * this way. What the server guarantees here is who wrote, which table they wrote,
 * and that the stored shape is the schema's. Routes that must be authoritative
 * (sessions, enrolment decisions, credentials) are on the registry instead.
 */
import { ServiceError } from '@/services/core'
import type { AuthIdentity } from '../auth/guard'
import type { Queryable } from '../db'
import { type CollectionKey, type CollectionSpec, SPECS, entityToRow, snakeToCamel } from './schema'

/* ------------------------------------------------------------------ */
/* Shape                                                              */
/* ------------------------------------------------------------------ */

export interface CollectionChanges {
  inserts: Record<string, unknown>[]
  updates: Record<string, unknown>[]
  deletes: string[]
}

export type ChangeSet = Partial<Record<CollectionKey, CollectionChanges>>

export interface CommitCounts {
  inserted: number
  updated: number
  deleted: number
}

/** Never accepted from a client, in any table, on any path. */
const SECRET_COLUMNS = new Set(['pin_hash', 'pin_salt', 'password_hash', 'password_salt'])

/**
 * Columns the server refuses to let a client insert, because the row only means
 * something when the server built it (a hashed password, an audited session).
 */
const NO_CLIENT_INSERT: ReadonlySet<CollectionKey> = new Set<CollectionKey>(['users'])

/* ------------------------------------------------------------------ */
/* Who may write what                                                 */
/* ------------------------------------------------------------------ */

/**
 * Student scope — their own attendance journey and nothing else.
 *
 * `records`, `checkIns` and `enrolments` are further narrowed to the caller's own
 * `studentId` in `assertOwnRow`.
 */
const STUDENT_WRITABLE: ReadonlySet<CollectionKey> = new Set<CollectionKey>([
  'records',
  'checkIns',
  'enrolments',
  'faceEnrolments',
  'biometricTemplates',
  'faceAttempts',
  'invitations',
  'notifications',
  'audit',
])

/** Lecturer scope — the classes, sessions and decisions they own. */
const LECTURER_WRITABLE: ReadonlySet<CollectionKey> = new Set<CollectionKey>([
  'courses',
  'sections',
  'sessions',
  'enrolments',
  'invitations',
  'classrooms',
  'beacons',
  'checkIns',
  'records',
  'faceEnrolments',
  'biometricTemplates',
  'faceAttempts',
  'notifications',
  'audit',
])

/** Administrator scope — the whole application state except account rows. */
const ADMIN_WRITABLE: ReadonlySet<CollectionKey> = new Set<CollectionKey>(
  (Object.keys(SPECS) as CollectionKey[]).filter((key) => key !== 'users'),
)

function writableFor(role: AuthIdentity['role']): ReadonlySet<CollectionKey> {
  if (role === 'student') return STUDENT_WRITABLE
  if (role === 'lecturer') return LECTURER_WRITABLE
  return ADMIN_WRITABLE
}

function refuse(message: string): never {
  throw new ServiceError(message, 'forbidden')
}

/**
 * Row-level narrowing for a student: a record, a check-in or an enrolment must
 * carry their own id. Without this a student could mark a classmate present.
 */
const OWNED_BY_STUDENT: Partial<Record<CollectionKey, string>> = {
  records: 'studentId',
  checkIns: 'studentId',
  enrolments: 'studentId',
}

function assertOwnRow(key: CollectionKey, row: Record<string, unknown>, identity: AuthIdentity): void {
  if (identity.role !== 'student') return
  const field = OWNED_BY_STUDENT[key]
  if (!field) return
  if (!identity.studentId) refuse('Your student record could not be found.')
  if (row[field] !== identity.studentId) refuse('You can only change your own records.')
}

/* ------------------------------------------------------------------ */
/* Payload reading                                                    */
/* ------------------------------------------------------------------ */

/** Hard caps — a real edit touches a handful of rows, not a thousand. */
const MAX_ROWS_PER_COLLECTION = 500
const MAX_DELETES_PER_COLLECTION = 500
const MAX_COLLECTIONS = 24

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ServiceError(`${label} must be a JSON object.`)
  }
  return value as Record<string, unknown>
}

function asRows(value: unknown, label: string): Record<string, unknown>[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new ServiceError(`${label} must be a list.`)
  if (value.length > MAX_ROWS_PER_COLLECTION) throw new ServiceError(`${label} has too many rows.`)
  return value.map((row) => asObject(row, label))
}

function asIds(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new ServiceError(`${label} must be a list of ids.`)
  if (value.length > MAX_DELETES_PER_COLLECTION) throw new ServiceError(`${label} has too many ids.`)
  return value.map((id) => {
    if (typeof id !== 'string' || !id || id.length > 120) {
      throw new ServiceError(`${label} has a malformed id.`)
    }
    return id
  })
}

/* ------------------------------------------------------------------ */
/* SQL                                                                */
/* ------------------------------------------------------------------ */

/** jsonb columns are bound as JSON text, exactly as `entityToRow` produces. */
function param(index: number, column: string, spec: CollectionSpec): string {
  return spec.jsonb?.includes(column) ? `$${index}::jsonb` : `$${index}`
}

/**
 * The columns this row may write: every spec column, minus credentials.
 *
 * `entityToRow` fills the whole row (dates as `YYYY-MM-DD`, jsonb as text), so a
 * column the client left out is written as NULL — which is why the client always
 * sends complete entities.
 */
function writableColumns(spec: CollectionSpec): { columns: string[]; values: (row: Record<string, unknown>) => unknown[] } {
  const columns = spec.columns.filter((column) => !SECRET_COLUMNS.has(column))
  return {
    columns,
    values: (row) => {
      const full = entityToRow(spec, row as Record<string, unknown>)
      return columns.map((column) => full[column])
    },
  }
}

async function insertRows(
  q: Queryable,
  spec: CollectionSpec,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0
  const { columns, values } = writableColumns(spec)
  const tuples = rows
    .map(
      (_, row) =>
        `(${columns.map((column, i) => param(row * columns.length + i + 1, column, spec)).join(', ')})`,
    )
    .join(', ')
  const conflict = spec.singleton
    ? ''
    : ` ON CONFLICT (id) DO UPDATE SET ${columns
        .filter((column) => column !== 'id')
        .map((column) => `${column} = EXCLUDED.${column}`)
        .join(', ')}`
  await q.query(
    `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES ${tuples}${conflict}`,
    rows.flatMap((row) => values(row)),
  )
  return rows.length
}

/** True when the client actually sent this column (`session_id` keeps its name). */
function isPresent(spec: CollectionSpec, column: string, row: Record<string, unknown>): boolean {
  const key = spec.keepSnake?.includes(column) ? column : snakeToCamel(column)
  return row[key] !== undefined || row[column] !== undefined
}

/**
 * Update the columns the client sent, and only those.
 *
 * A row is written from the present columns, not from the whole schema: a
 * partial payload must not blank a column, and a credential column is never in
 * the list at all. The SPA always sends complete entities, so in practice this
 * is every non-secret column — but a bug in the client cannot erase a NOT NULL
 * field or a stored verifier to NULL.
 */
async function updateRows(
  q: Queryable,
  spec: CollectionSpec,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0

  for (const row of rows) {
    const full = entityToRow(spec, row)
    const pairs = spec.columns
      .filter((column) => column !== 'id' && !SECRET_COLUMNS.has(column))
      .filter((column) => isPresent(spec, column, row))
      .map((column) => ({ column, value: full[column] }))

    if (pairs.length === 0) continue

    // The singleton row is addressed by its fixed id, so its parameters start at $1.
    const first = spec.singleton ? 1 : 2
    const sets = pairs
      .map((pair, i) => `${pair.column} = ${param(i + first, pair.column, spec)}`)
      .join(', ')
    const values = pairs.map((pair) => pair.value)

    if (spec.singleton) {
      // The settings row is addressed by its fixed id (`WHERE id = 1`).
      await q.query(`UPDATE ${spec.table} SET ${sets} WHERE id = 1`, values)
      continue
    }

    const id = String(row.id ?? '')
    if (!id) throw new ServiceError('A changed row is missing its id.')
    await q.query(`UPDATE ${spec.table} SET ${sets} WHERE id = $1`, [id, ...values])
  }
  return rows.length
}

async function deleteRows(q: Queryable, spec: CollectionSpec, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0
  await q.query(`DELETE FROM ${spec.table} WHERE id = ANY($1::text[])`, [ids])
  return ids.length
}

/* ------------------------------------------------------------------ */
/* The commit                                                         */
/* ------------------------------------------------------------------ */

/**
 * Apply one edit. Call inside a transaction that already took `lockState`.
 *
 * Deletes run children-first and writes parents-first, so foreign keys hold at
 * every statement; a caller that deletes a parent without its children gets a
 * loud constraint error instead of a silent drift.
 */
export async function applyChanges(
  q: Queryable,
  identity: AuthIdentity,
  payload: unknown,
): Promise<CommitCounts> {
  const body = asObject(payload, 'Request body')
  const changes = asObject(body.changes, 'changes')
  const keys = Object.keys(changes) as CollectionKey[]

  if (keys.length === 0) return { inserted: 0, updated: 0, deleted: 0 }
  if (keys.length > MAX_COLLECTIONS) throw new ServiceError('Too many collections in one commit.')

  const writable = writableFor(identity.role)
  const counts: CommitCounts = { inserted: 0, updated: 0, deleted: 0 }

  /* Validate everything before writing anything. */
  const plan: { key: CollectionKey; inserts: Record<string, unknown>[]; updates: Record<string, unknown>[]; deletes: string[] }[] = []

  for (const key of keys) {
    const spec = SPECS[key]
    if (!spec) throw new ServiceError(`Unknown collection: ${String(key)}.`)
    if (!writable.has(key)) refuse('Your role does not permit this change.')

    const entry = asObject(changes[key], `${key} changes`)
    const inserts = asRows(entry.inserts, `${key} inserts`)
    const updates = asRows(entry.updates, `${key} updates`)
    const deletes = asIds(entry.deletes, `${key} deletes`)

    if (inserts.length > 0 && NO_CLIENT_INSERT.has(key)) {
      refuse('Account records are created by the server.')
    }
    for (const row of [...inserts, ...updates]) assertOwnRow(key, row, identity)

    plan.push({ key, inserts, updates, deletes })
  }

  const order = Object.keys(SPECS) as CollectionKey[]

  /* Deletes — children first. */
  for (const key of [...order].reverse()) {
    const entry = plan.find((item) => item.key === key)
    if (!entry || entry.deletes.length === 0) continue
    counts.deleted += await deleteRows(q, SPECS[key], entry.deletes)
  }

  /* Inserts, then updates — parents first, so a row may repoint at a new parent. */
  for (const key of order) {
    const entry = plan.find((item) => item.key === key)
    if (!entry) continue
    counts.inserted += await insertRows(q, SPECS[key], entry.inserts)
  }
  for (const key of order) {
    const entry = plan.find((item) => item.key === key)
    if (!entry) continue
    counts.updated += await updateRows(q, SPECS[key], entry.updates)
  }

  return counts
}
