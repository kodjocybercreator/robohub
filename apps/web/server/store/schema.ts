/**
 * Relational mapping for the ROBOHUB application state.
 *
 * The client model is one `Database` object (`src/store/db.ts`); the database
 * is one table per collection (`apps/db/migrations/0001_init.sql`). This module
 * is the only place that knows how a row becomes an entity and how an entity
 * becomes a column value, so hydrate and persist never guess.
 *
 * Column lists are transcribed from 0001_init.sql deliberately: a renamed or
 * missing column must fail loudly here instead of silently round-tripping null.
 */
import type { Database } from '@/store/db'

export interface CollectionSpec {
  /** Postgres table name. */
  table: string
  /** Columns in table order — every column the model maps onto. */
  columns: readonly string[]
  /** One row with a fixed id (the `settings` singleton). */
  singleton?: boolean
  /** Columns whose TypeScript name is already snake_case (`session_id`). */
  keepSnake?: readonly string[]
  /** jsonb columns — written with an explicit `::jsonb` cast. */
  jsonb?: readonly string[]
  /** `date` columns — `YYYY-MM-DD` in SQL, ISO midnight in the app. */
  date?: readonly string[]
  /** Columns that may be SQL NULL and stay `null` in the model. */
  nullOk?: readonly string[]
  /** Columns whose SQL NULL must round-trip as `''` (non-nullable in TS). */
  nullAsEmpty?: readonly string[]
}

/**
 * One entry per `Database` collection, declared in foreign-key-safe order:
 * parents first for inserts, children first once the list is reversed for
 * deletes.
 *
 * The `Record<keyof Omit<Database, 'version'>, ...>` type is the guard: adding
 * a collection to the local model without mapping it here fails type-checking.
 */
export const SPECS: Record<keyof Omit<Database, 'version'>, CollectionSpec> = {
  users: {
    table: 'users',
    columns: [
      'id',
      'email',
      'password_hash',
      'password_salt',
      'role',
      'status',
      'display_name',
      'created_at',
      'last_login_at',
    ],
  },
  academicYears: {
    table: 'academic_years',
    columns: ['id', 'name', 'start_date', 'end_date', 'is_current'],
    date: ['start_date', 'end_date'],
  },
  semesters: {
    table: 'semesters',
    columns: ['id', 'academic_year_id', 'name', 'start_date', 'end_date', 'is_current'],
    date: ['start_date', 'end_date'],
  },
  lecturers: {
    table: 'lecturers',
    columns: ['id', 'user_id', 'staff_id', 'full_name', 'email', 'department', 'status', 'created_at'],
  },
  students: {
    table: 'students',
    columns: [
      'id',
      'user_id',
      'university_id',
      'full_name',
      'university_email',
      'programme',
      'department',
      'level',
      'pin_hash',
      'pin_salt',
      'pin_set',
      'status',
      'photo_url',
      'created_at',
    ],
  },
  courses: {
    table: 'courses',
    columns: ['id', 'code', 'title', 'lead_lecturer_id', 'credit_hours', 'description', 'created_at'],
  },
  classrooms: {
    table: 'classrooms',
    columns: ['id', 'code', 'name', 'building', 'capacity', 'created_at'],
  },
  beacons: {
    table: 'beacons',
    columns: [
      'id',
      'device_id',
      'name',
      'hardware',
      'status',
      'battery_level',
      'ble_advertising',
      'wifi_connected',
      'last_seen_at',
      'current_classroom_id',
      'created_at',
    ],
    nullOk: ['battery_level', 'last_seen_at', 'current_classroom_id'],
  },
  sections: {
    table: 'course_sections',
    columns: [
      'id',
      'course_id',
      'name',
      'lecturer_id',
      'classroom_id',
      'academic_year_id',
      'semester_id',
      'capacity',
      'schedule',
      'requires_approval',
      'is_archived',
      'created_at',
    ],
    jsonb: ['schedule'],
  },
  enrolments: {
    table: 'enrolments',
    columns: [
      'id',
      'course_section_id',
      'student_id',
      'status',
      'source',
      'requested_at',
      'decided_at',
      'decided_by_id',
      'note',
    ],
  },
  invitations: {
    table: 'invitations',
    columns: [
      'id',
      'course_section_id',
      'lecturer_id',
      'academic_year_id',
      'semester_id',
      'token',
      'enrolment_deadline',
      'is_active',
      'revoked_at',
      'created_at',
      'expires_at',
      'view_count',
    ],
  },
  notifications: {
    table: 'notifications',
    columns: ['id', 'user_id', 'role', 'type', 'title', 'body', 'read', 'created_at', 'href'],
  },
  sessions: {
    table: 'sessions',
    columns: [
      'id',
      'course_section_id',
      'classroom_id',
      'beacon_id',
      'lecturer_id',
      'status',
      'starts_at',
      'ends_at',
      'duration_minutes',
      'qr_token',
      'qr_token_version',
      'qr_expires_at',
      'created_at',
      'ended_at',
    ],
  },
  records: {
    table: 'attendance_records',
    columns: [
      'id',
      'session_id',
      'course_section_id',
      'student_id',
      'status',
      'recorded_at',
      'reference',
      'verification_method',
      'beacon_device_id',
      'rssi',
      'face_verification',
    ],
    keepSnake: ['session_id'],
    jsonb: ['face_verification'],
    nullOk: ['rssi'],
  },
  faceEnrolments: {
    table: 'face_enrolments',
    columns: [
      'id',
      'student_id',
      'status',
      'consent',
      'enrolled_at',
      'updated_at',
      'sample_count',
      'quality_score',
      'template_id',
    ],
    jsonb: ['consent'],
  },
  biometricTemplates: {
    table: 'biometric_templates',
    columns: [
      'id',
      'student_id',
      'face_enrolment_id',
      'payload',
      'scheme',
      'model_version',
      'created_at',
      'updated_at',
      'revoked_at',
    ],
  },
  faceAttempts: {
    table: 'face_attempts',
    columns: [
      'id',
      'session_id',
      'student_id',
      'outcome',
      'similarity',
      'threshold',
      'liveness',
      'reason',
      'attempt_no',
      'decided_by',
      'created_at',
    ],
  },
  checkIns: {
    table: 'check_ins',
    columns: [
      'id',
      'session_id',
      'student_id',
      'stage',
      'attempt_count',
      'qr_verified_at',
      'beacon_verified_at',
      'face_verified_at',
      'confirmed_at',
      'failed_at',
      'failure_reason',
      'alternative_requested_at',
      'updated_at',
    ],
  },
  audit: {
    table: 'audit_log',
    columns: [
      'id',
      'actor_id',
      'actor_role',
      'actor_name',
      'action',
      'entity',
      'entity_id',
      'detail',
      'created_at',
    ],
  },
  settings: {
    table: 'settings',
    singleton: true,
    columns: [
      'institution_name',
      'institution_tagline',
      'logo_uploaded',
      'academic_year_id',
      'semester_id',
      'default_duration_minutes',
      'qr_expiry_minutes',
      'requires_enrolment_approval',
      'attendance_window_size_minutes',
      'min_rssi',
      'setup_complete',
      'biometric',
    ],
    jsonb: ['biometric'],
    nullAsEmpty: ['academic_year_id', 'semester_id'],
  },
}

export type CollectionKey = keyof typeof SPECS

/** Collection keys in insert order (parents first). */
export const COLLECTIONS = Object.keys(SPECS) as CollectionKey[]

/* ------------------------------------------------------------------ */
/* Row <-> entity conversion                                           */
/* ------------------------------------------------------------------ */

export type Row = Record<string, unknown>

export function snakeToCamel(column: string): string {
  return column.replace(/_([a-z0-9])/g, (_match, char: string) => char.toUpperCase())
}

export function camelToSnake(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
}

/** TypeScript property name for a column (`session_id` stays `session_id`). */
function entityKey(spec: CollectionSpec, column: string): string {
  return spec.keepSnake?.includes(column) ? column : snakeToCamel(column)
}

/**
 * Postgres row → model entity.
 *
 * SQL NULL becomes the absence of an optional property, except where the model
 * declares `null` as a real value (`nullOk`) or as `''` (`nullAsEmpty`).
 */
export function rowToEntity(spec: CollectionSpec, row: Row): Row {
  const entity: Row = {}
  for (const column of spec.columns) {
    const value = row[column]
    if (value === undefined) continue
    if (value === null) {
      if (spec.nullAsEmpty?.includes(column)) {
        entity[entityKey(spec, column)] = ''
      } else if (spec.nullOk?.includes(column)) {
        entity[entityKey(spec, column)] = null
      }
      continue
    }
    if (spec.date?.includes(column)) {
      entity[entityKey(spec, column)] = `${String(value)}T00:00:00.000Z`
      continue
    }
    entity[entityKey(spec, column)] = value
  }
  return entity
}

/**
 * Model entity → column values, ready for a parameterised statement.
 *
 * This is also the canonical form used to decide whether a row changed, so the
 * comparison is insensitive to key order and to `undefined` vs missing.
 */
export function entityToRow(spec: CollectionSpec, entity: Row): Row {
  const row: Row = {}
  for (const column of spec.columns) {
    const value = entity[entityKey(spec, column)]
    if (value === undefined || value === null) {
      row[column] = null
    } else if (value === '' && spec.nullAsEmpty?.includes(column)) {
      row[column] = null
    } else if (spec.date?.includes(column) && typeof value === 'string') {
      row[column] = value.slice(0, 10)
    } else if (spec.jsonb?.includes(column)) {
      /*
       * Bind jsonb as JSON text, not as a driver value. node-postgres turns a
       * JS array into a Postgres array literal, which `$n::jsonb` rejects
       * ("invalid input syntax for type json") — and `schedule` is an array.
       * Stringifying here also makes the canonical comparison below stable for
       * both objects and arrays.
       */
      row[column] = JSON.stringify(value)
    } else {
      row[column] = value
    }
  }
  return row
}
