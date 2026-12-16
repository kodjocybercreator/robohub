/**
 * Stage A integration checks.
 *
 * These run against the real schema when a database is reachable (a
 * `DATABASE_URL`, or the gitignored `.env.local`) and skip otherwise, so
 * `npm run verify` stays green offline. Nothing is ever committed: every write
 * path runs inside a transaction that is rolled back on purpose.
 */
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { afterAll, describe, expect, it } from 'vitest'
import { STORAGE_VERSION } from '@/store/db'
import { closePool, query, withTransaction } from '../db'
import { createApp } from '../app'
import { COLLECTIONS, SPECS, entityToRow, rowToEntity } from '../store/schema'
import { hydrate, lockState, persistChanges, toClientState } from '../store/state'

const DB_TIMEOUT = 30_000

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
/* Mapping — always runs, no database required                         */
/* ------------------------------------------------------------------ */

describe('row <-> entity mapping', () => {
  it('keeps AttendanceRecord.session_id verbatim', () => {
    const spec = SPECS.records
    const entity = rowToEntity(spec, {
      id: 'rec_1',
      session_id: 'ses_1',
      course_section_id: 'sec_1',
      student_id: 'stu_1',
      status: 'present',
      recorded_at: '2026-11-16T10:00:00.000Z',
      reference: 'REF-1',
      verification_method: 'ble-simulated',
      beacon_device_id: 'beacon-1',
      rssi: -58,
      face_verification: null,
    })
    expect(entity.session_id).toBe('ses_1')
    expect(entity).not.toHaveProperty('sessionId')
    expect(entity.faceVerification).toBeUndefined()
    // and the round trip is stable
    expect(entityToRow(spec, entity).session_id).toBe('ses_1')
  })

  it('maps SQL NULL to the shape the model expects', () => {
    const beacon = rowToEntity(SPECS.beacons, {
      id: 'bea_1',
      device_id: 'hw-1',
      name: 'Beacon',
      hardware: 'Estimote',
      status: 'active',
      battery_level: null,
      ble_advertising: false,
      wifi_connected: false,
      last_seen_at: null,
      current_classroom_id: null,
      created_at: '2026-11-16T10:00:00.000Z',
    })
    // nullable in the model -> stays null
    expect(beacon.batteryLevel).toBeNull()
    expect(beacon.lastSeenAt).toBeNull()
    // optional in the model (no link to a user account) -> the key is absent
    const student = rowToEntity(SPECS.students, {
      id: 'stu_2',
      user_id: null,
      university_id: 'UG-2',
      full_name: 'Unlinked student',
      university_email: 'u@example.com',
      programme: 'BSc',
      department: 'CS',
      level: 100,
      pin_hash: null,
      pin_salt: null,
      pin_set: false,
      status: 'active',
      photo_url: null,
      created_at: '2026-11-16T10:00:00.000Z',
    })
    expect('userId' in student).toBe(false)
    expect('pinHash' in student).toBe(false)
    expect(student.pinSet).toBe(false)

    const settings = rowToEntity(SPECS.settings, {
      ...entityToRow(SPECS.settings, { institutionName: 'ROBOHUB', biometric: {} }),
      academic_year_id: null,
    })
    // non-nullable in the model -> '' instead of null
    expect(settings.academicYearId).toBe('')
    expect(entityToRow(SPECS.settings, settings).academic_year_id).toBeNull()
  })

  it('round-trips SQL date columns as ISO midnight', () => {
    const spec = SPECS.academicYears
    const entity = rowToEntity(spec, {
      id: 'ay_1',
      name: '2026/2027',
      start_date: '2026-09-01',
      end_date: '2027-06-30',
      is_current: true,
    })
    expect(entity.startDate).toBe('2026-09-01T00:00:00.000Z')
    const row = entityToRow(spec, entity)
    expect(row.start_date).toBe('2026-09-01')
    expect(entityToRow(spec, rowToEntity(spec, row))).toEqual(row)
  })

  it('covers every collection exactly once', () => {
    expect(COLLECTIONS).toHaveLength(Object.keys(SPECS).length)
    expect(COLLECTIONS).toContain('settings')
    expect(COLLECTIONS).not.toContain('version')
    // settings is declared last: it references academic years and semesters.
    expect(COLLECTIONS[COLLECTIONS.length - 1]).toBe('settings')
  })
})

/* ------------------------------------------------------------------ */
/* Redaction — always runs, no database required                       */
/* ------------------------------------------------------------------ */

describe('toClientState', () => {
  it('strips credentials and biometric payloads', () => {
    const state = toClientState({
      version: STORAGE_VERSION,
      users: [
        {
          id: 'usr_1',
          email: 'a@example.com',
          passwordHash: 'pbkdf2$secret',
          passwordSalt: 'salt',
          role: 'admin',
          status: 'active',
          displayName: 'A',
          createdAt: '2026-11-16T10:00:00.000Z',
        },
      ],
      students: [
        {
          id: 'stu_1',
          universityId: 'UG-1',
          fullName: 'Student',
          universityEmail: 's@example.com',
          programme: 'BSc',
          department: 'CS',
          level: 100,
          pinHash: 'pin$secret',
          pinSalt: 'pin-salt',
          pinSet: true,
          status: 'active',
          createdAt: '2026-11-16T10:00:00.000Z',
        },
      ],
      lecturers: [],
      academicYears: [],
      semesters: [],
      courses: [],
      sections: [],
      enrolments: [],
      invitations: [],
      classrooms: [],
      beacons: [],
      sessions: [],
      records: [],
      notifications: [],
      audit: [],
      settings: {
        institutionName: 'ROBOHUB',
        institutionTagline: '',
        logoUploaded: false,
        academicYearId: '',
        semesterId: '',
        defaultDurationMinutes: 90,
        qrExpiryMinutes: 5,
        requiresEnrolmentApproval: true,
        attendanceWindowSizeMinutes: 15,
        minRssi: -70,
        setupComplete: false,
        biometric: {
          enabled: true,
          consentVersion: '2026-01',
          minSimilarity: 50,
          maxAttemptsPerSession: 3,
          livenessRequired: true,
          alternativeAllowed: true,
          alternativeNote: 'note',
          retentionDays: 90,
        },
      },
      faceEnrolments: [],
      biometricTemplates: [
        {
          id: 'tpl_1',
          studentId: 'stu_1',
          faceEnrolmentId: 'fen_1',
          payload: 'descriptor-material',
          scheme: 'obfuscated',
          modelVersion: 'v1',
          createdAt: '2026-11-16T10:00:00.000Z',
          updatedAt: '2026-11-16T10:00:00.000Z',
        },
      ],
      faceAttempts: [],
      checkIns: [],
    })

    const serialised = JSON.stringify(state)
    expect(serialised).not.toContain('secret')
    expect(serialised).not.toContain('descriptor-material')
    expect(state.users[0]?.passwordHash).toBe('')
    expect(state.students[0]).not.toHaveProperty('pinHash')
    expect(state.biometricTemplates[0]?.payload).toBe('')
    expect(state.biometricTemplates[0]?.revokedAt).toBeUndefined()
    // the source object is untouched — only the response copy is redacted
    expect(state.users[0]?.email).toBe('a@example.com')
  })
})

/* ------------------------------------------------------------------ */
/* Database — skipped when unreachable                                 */
/* ------------------------------------------------------------------ */

describe.skipIf(!hasDatabase)('database state layer', () => {
  afterAll(async () => {
    await closePool()
  })

  it(
    'hydrates every collection from the real schema',
    async () => {
      const db = await hydrate()
      expect(db.version).toBe(STORAGE_VERSION)
      for (const key of COLLECTIONS) {
        const value = db[key as keyof typeof db]
        if (key === 'settings') {
          expect(value).toBeTruthy()
        } else {
          expect(Array.isArray(value)).toBe(true)
        }
      }
      expect(typeof db.settings.biometric.minSimilarity).toBe('number')
      // the one snake_case field in the model must survive the trip
      for (const record of db.records) expect(record.session_id).toBeTypeOf('string')
      // credentials are hydrated server-side even though clients never see them
      expect(db.users.every((user) => user.passwordHash.length > 0)).toBe(true)
    },
    DB_TIMEOUT,
  )

  it(
    'persists insert/update/upsert/delete and always rolls back',
    async () => {
      const summary = await withTransaction(async (client) => {
        await lockState(client)
        const before = await hydrate(client)
        const after = structuredClone(before)

        /* an untouched clone must produce no writes at all */
        expect(await persistChanges(client, before, structuredClone(before))).toEqual({
          inserted: 0,
          updated: 0,
          deleted: 0,
        })

        const user = before.users[0]
        if (!user) throw new Error('seed a user first')

        /* insert */
        after.classrooms.push({
          id: 'class_smoke_test',
          code: 'SMOKE-1',
          name: 'Smoke test room',
          building: 'QA',
          capacity: 10,
          createdAt: new Date().toISOString(),
        })
        /* update an existing row */
        after.classrooms[0] = { ...after.classrooms[0], name: `${after.classrooms[0].name} (smoke)` }
        /* singleton upsert */
        after.settings = { ...after.settings, institutionName: 'ROBOHUB (smoke)' }

        const counts = await persistChanges(client, before, after)
        expect(counts).toEqual({ inserted: 1, updated: 2, deleted: 0 })

        const inserted = await client.query('SELECT name FROM classrooms WHERE id = $1', ['class_smoke_test'])
        expect(inserted.rows).toEqual([{ name: 'Smoke test room' }])
        const settings = await client.query('SELECT institution_name FROM settings WHERE id = 1')
        expect(settings.rows[0]?.institution_name).toBe('ROBOHUB (smoke)')

        /* delete the row we just inserted, in a second pass */
        const emptied = structuredClone(after)
        emptied.classrooms = emptied.classrooms.filter((room) => room.id !== 'class_smoke_test')
        const deleteCounts = await persistChanges(client, after, emptied)
        expect(deleteCounts.deleted).toBe(1)

        /* a notification insert exercises the jsonb-free child path + FK */
        const notified = structuredClone(emptied)
        notified.notifications.push({
          id: 'ntf_smoke_test',
          userId: user.id,
          role: user.role,
          type: 'system',
          title: 'Smoke',
          body: 'Rolled back.',
          read: false,
          createdAt: new Date().toISOString(),
        })
        expect((await persistChanges(client, emptied, notified)).inserted).toBe(1)

        throw new Error('rollback-on-purpose')
      }).catch((error: unknown) => error)

      expect(summary).toBeInstanceOf(Error)
      expect((summary as Error).message).toBe('rollback-on-purpose')

      /* nothing survives the rollback */
      expect(await query('SELECT id FROM classrooms WHERE id = $1', ['class_smoke_test'])).toHaveLength(0)
      expect(await query('SELECT id FROM notifications WHERE id = $1', ['ntf_smoke_test'])).toHaveLength(0)
    },
    DB_TIMEOUT,
  )
})

/* ------------------------------------------------------------------ */
/* HTTP surface — skipped when unreachable                             */
/* ------------------------------------------------------------------ */

describe.skipIf(!hasDatabase)('HTTP api', () => {
  let server: Server | null = null
  let base = ''

  afterAll(async () => {
    server?.close()
    await closePool()
  })

  async function start(): Promise<string> {
    if (base) return base
    server = createServer(createApp() as never)
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
    const address = server?.address()
    if (!address || typeof address === 'string') throw new Error('test server did not bind a TCP port')
    base = `http://127.0.0.1:${address.port}`
    return base
  }

  it(
    'serves /api/health with a database round-trip',
    async () => {
      const origin = await start()
      const response = await fetch(`${origin}/api/health`)
      expect(response.status).toBe(200)
      const body = (await response.json()) as { ok: boolean; db: string; latencyMs: number }
      expect(body).toMatchObject({ ok: true, db: 'up' })
      expect(body.latencyMs).toBeGreaterThanOrEqual(0)
    },
    DB_TIMEOUT,
  )

  it(
    'refuses the full state without a session',
    async () => {
      const origin = await start()
      const response = await fetch(`${origin}/api/state`)
      expect(response.status).toBe(401)
      expect(response.headers.get('content-type')).toContain('application/json')
    },
    DB_TIMEOUT,
  )

  it(
    'serves /api/public/state to a signed-out visitor, without people',
    async () => {
      const origin = await start()
      const response = await fetch(`${origin}/api/public/state`)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      const body = (await response.json()) as {
        version: number
        students: unknown[]
        users: unknown[]
        sections: unknown[]
        invitations: Array<{ isActive: boolean }>
      }
      expect(body.version).toBe(STORAGE_VERSION)
      expect(body.students).toEqual([])
      expect(body.users).toEqual([])
      expect(body.sections.length).toBeGreaterThan(0)
      expect(body.invitations.every((invitation) => invitation.isActive)).toBe(true)
    },
    DB_TIMEOUT,
  )

  it(
    'answers unknown API routes with JSON, not the SPA shell',
    async () => {
      const origin = await start()
      const response = await fetch(`${origin}/api/nope`)
      expect(response.status).toBe(404)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect((await response.json())).toHaveProperty('error')
    },
    DB_TIMEOUT,
  )
})
