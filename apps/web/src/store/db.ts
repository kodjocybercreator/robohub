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
 */
export const STORAGE_VERSION = 2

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
 * Salted SHA-256 password digest.
 *
 * Honest status: this is real hashing, but it is a stand-in for argon2/bcrypt,
 * which the backend must use. Never ship this as production credential storage.
 */
export async function hashPassword(password: string, salt: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const data = new TextEncoder().encode(`${salt}:${password}`)
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Fallback for non-secure contexts — demo only.
  let h = 0
  const s = `${salt}:${password}`
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `fallback_${(h >>> 0).toString(16)}`
}

export function loadDatabase(): Database | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    let parsed = JSON.parse(raw) as Database
    if (parsed.version === 1) parsed = migrateV1toV2(parsed)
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

/** Fill anything a partial/older payload is missing so reads never crash. */
function normalise(db: Database): Database {
  db.faceEnrolments ??= []
  db.biometricTemplates ??= []
  db.faceAttempts ??= []
  db.checkIns ??= []
  db.settings.biometric ??= defaultBiometricSettings()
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
