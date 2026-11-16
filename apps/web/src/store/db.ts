import type {
  AppNotification,
  AuditLogEntry,
  AttendanceRecord,
  AttendanceSession,
  AcademicYear,
  Beacon,
  BiometricSettings,
  BiometricTemplate,
  CheckIn,
  ClassEnrolment,
  Classroom,
  Course,
  CourseSection,
  EnrolmentInvitation,
  FaceAttempt,
  FaceEnrolment,
  Lecturer,
  Semester,
  Student,
  SystemSettings,
  User,
} from './types'
import { LEGACY_SALT, createSecret } from './credentials'

/**
 * Local persistence layer.
 *
 * This module is the single seam between the UI and storage. Every screen
 * reads and writes through `services/*`, which call into here. When the real
 * Express + PostgreSQL backend arrives, only the services change.
 *
 * Honest status: this is NOT a database. It is browser-persisted state used
 * while the backend is deferred. See docs/BACKEND-DEFERRAL.md.
 */

export const STORAGE_KEY = 'robohub.attendance.store'
/**
 * v1 — original demo store.
 * v2 — adds the biometrics layer (face enrolments, protected templates,
 *      attempt audit, per-session check-in stages) and the biometric
 *      settings block.
 * v3 — credential hardening: PINs are no longer stored in clear text, every
 *      credential carries its own salt, verifiers move to PBKDF2-SHA256, and
 *      the biometric attempt-retention purge runs automatically on hydrate.
 */
export const STORAGE_VERSION = 3

export interface Database {
  version: number
  users: User[]
  students: Student[]
  lecturers: Lecturer[]
  academicYears: AcademicYear[]
  semesters: Semester[]
  courses: Course[]
  sections: CourseSection[]
  enrolments: ClassEnrolment[]
  invitations: EnrolmentInvitation[]
  classrooms: Classroom[]
  beacons: Beacon[]
  sessions: AttendanceSession[]
  records: AttendanceRecord[]
  notifications: AppNotification[]
  audit: AuditLogEntry[]
  settings: SystemSettings
  /* Biometrics — see docs/BIOMETRICS.md */
  faceEnrolments: FaceEnrolment[]
  /** Protected: read only inside services/biometrics.ts. */
  biometricTemplates: BiometricTemplate[]
  faceAttempts: FaceAttempt[]
  checkIns: CheckIn[]
}

/** Default face-verification policy — administrators may change it. */
export function defaultBiometricSettings(): BiometricSettings {
  return {
    enabled: true,
    consentVersion: '2026-01',
    minSimilarity: 50,
    maxAttemptsPerSession: 3,
    livenessRequired: true,
    alternativeAllowed: true,
    alternativeNote:
      'If you cannot or do not want to enrol your face, contact your lecturer for a staff-assisted identity check before the session ends.',
    retentionDays: 90,
  }
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
}

/** Cryptographically random, URL-safe token — used for invitation links. */
export function secureToken(bytes = 24): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Read the store, migrating it forward to the current schema.
 *
 * Async because the v2 → v3 migration re-hashes every clear-text PIN with
 * PBKDF2; callers await it before rendering.
 */
export async function loadDatabase(): Promise<Database | null> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    let parsed = JSON.parse(raw) as Database
    if (parsed.version === 1) parsed = migrateV1toV2(parsed)
    if (parsed.version === 2) parsed = await migrateV2toV3(parsed)
    if (parsed.version !== STORAGE_VERSION) {
      // Unknown version — rebuild from seed rather than guess.
      return null
    }
    return normalise(parsed)
  } catch {
    return null
  }
}

/**
 * v1 → v2: add the biometrics collections and policy block, keeping every
 * existing record (institution setup, rosters, history) intact.
 */
function migrateV1toV2(old: Database): Database {
  const next = old as unknown as Database
  next.version = 2
  next.faceEnrolments = []
  next.biometricTemplates = []
  next.faceAttempts = []
  next.checkIns = []
  if (!next.settings.biometric) next.settings.biometric = defaultBiometricSettings()
  return next
}

/**
 * v2 → v3: credential hardening.
 *
 * 1. v2 stored student PINs in clear text (`student.pin`). Each one is
 *    replaced by a fresh PBKDF2 verifier plus its own salt, and the clear
 *    text is deleted. Doing this eagerly means the plain-text PIN does not
 *    survive one more page load.
 * 2. v2 hashed every staff password with one shared salt. That salt is
 *    recorded per account so existing credentials still verify, and each one
 *    is re-hashed with a per-account salt on the next successful sign-in.
 */
async function migrateV2toV3(old: Database): Promise<Database> {
  const next = old as unknown as Database

  const legacyStudents = next.students as Array<Student & { pin?: string }>
  for (const student of legacyStudents) {
    if (typeof student.pin === 'string' && student.pin.length > 0) {
      const verifier = await createSecret(student.pin)
      student.pinHash = verifier.hash
      student.pinSalt = verifier.salt
      student.pinSet = true
    }
    // Drop the clear-text credential from the payload entirely.
    delete student.pin
  }

  for (const user of next.users) {
    if (!user.passwordSalt) user.passwordSalt = LEGACY_SALT
  }

  next.version = 3
  return next
}

/** Fill anything a partial/older payload is missing so reads never crash. */
function normalise(db: Database): Database {
  db.faceEnrolments ??= []
  db.biometricTemplates ??= []
  db.faceAttempts ??= []
  db.checkIns ??= []
  db.settings.biometric ??= defaultBiometricSettings()
  for (const user of db.users) {
    if (!user.passwordSalt) user.passwordSalt = LEGACY_SALT
  }
  for (const student of db.students as Array<Student & { pin?: string }>) {
    // Defensive: never keep a clear-text PIN, whatever the payload said.
    if ('pin' in student) delete student.pin
  }
  return db
}

export function saveDatabase(db: Database): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
  } catch (error) {
    console.error('[robohub] Failed to persist store', error)
  }
}

export function clearDatabase(): void {
  localStorage.removeItem(STORAGE_KEY)
}
