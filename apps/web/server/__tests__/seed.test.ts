/**
 * Seed integration check.
 *
 * The database is seeded by `npm run db:seed`, which persists the app's own
 * `buildSeed()` (`src/store/seed.ts`). This test asserts that what landed is
 * the real class roster from `src/data/roster.ts` — index numbers, names, and
 * activated PINs — so a seed that quietly falls back to fictional students
 * fails here instead of in the demo.
 *
 * Runs only when a database is reachable (same loader and skip rule as
 * `state.test.ts`) and only reads.
 */
import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { CLASS_ROSTER } from '@/data/roster'
import { closePool } from '../db'
import { hydrate } from '../store/state'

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

describe.skipIf(!hasDatabase)('seeded database', () => {
  afterAll(async () => {
    await closePool()
  })

  it(
    'holds the real class roster with activated PINs',
    async () => {
      const db = await hydrate()
      expect(db.students.length).toBeGreaterThanOrEqual(CLASS_ROSTER.length)

      const byUniversityId = new Map(
        db.students.map((student) => [student.universityId.toUpperCase(), student]),
      )

      for (const member of CLASS_ROSTER) {
        const student = byUniversityId.get(member.indexNumber.toUpperCase())
        expect(student, `roster student ${member.indexNumber} is missing`).toBeTruthy()
        expect(student?.fullName).toBe(member.fullName)
        expect(student?.pinSet).toBe(true)
        // a per-student PBKDF2 verifier — never the clear-text demo PIN
        expect(student?.pinHash?.startsWith('pbkdf2$')).toBe(true)
        expect(student?.pinSalt).toBeTypeOf('string')
      }

      // The eight index numbers are the sign-in identity of this class.
      expect(CLASS_ROSTER).toHaveLength(8)
      expect(byUniversityId.size).toBeGreaterThanOrEqual(8)
    },
    DB_TIMEOUT,
  )
})
