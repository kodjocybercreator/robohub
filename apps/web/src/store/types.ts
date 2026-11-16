/**
 * ROBOHUB Attendance System — domain model.
 *
 * These types describe the real product entities. They are persisted by the
 * local store for now and will map directly onto the PostgreSQL schema when
 * the backend is introduced.
 *
 * Note: string-literal unions instead of enums (TypeScript `erasableSyntaxOnly`).
 */

/* ------------------------------------------------------------------ */
/* Identity & access                                                   */
/* ------------------------------------------------------------------ */

export type Role = 'super_admin' | 'admin' | 'lecturer' | 'student'

/**
 * The persisted store shape lives in `store/db.ts`; re-exported here so
 * service modules can import every domain type from one place.
 */
export type { Database } from './db'

export type AccountStatus = 'active' | 'inactive' | 'suspended'

export interface User {
  id: string
  email: string
  /** PBKDF2-SHA256 verifier (or a legacy v2 digest awaiting upgrade). */
  passwordHash: string
  /** Per-account salt. Never shared between accounts. */
  passwordSalt: string
  role: Role
  status: AccountStatus
  displayName: string
  createdAt: string
  lastLoginAt?: string
}

export interface Student {
  id: string
  userId?: string
  universityId: string
  fullName: string
  universityEmail: string
  programme: string
  department: string
  level: number
  /**
   * PBKDF2-SHA256 verifier for the student's PIN. The PIN itself is never
   * stored, and never leaves the sign-in / attendance-verification path.
   */
  pinHash?: string
  /** Per-student salt for `pinHash`. */
  pinSalt?: string
  /** True once the student has an activated account with a PIN. */
  pinSet: boolean
  status: AccountStatus
  /** Optional registered profile photo — never used as biometric data. */
  photoUrl?: string
  createdAt: string
}

export interface Lecturer {
  id: string
  userId?: string
  staffId: string
  fullName: string
  email: string
  department: string
  status: AccountStatus
  createdAt: string
}

/* ------------------------------------------------------------------ */
/* Academic structure                                                  */
/* ------------------------------------------------------------------ */

export interface AcademicYear {
  id: string
  name: string
  startDate: string
  endDate: string
  isCurrent: boolean
}

export interface Semester {
  id: string
  academicYearId: string
  name: 'First Semester' | 'Second Semester'
  startDate: string
  endDate: string
  isCurrent: boolean
}

export interface Course {
  id: string
  code: string
  title: string
  leadLecturerId: string
  creditHours: number
  description?: string
  createdAt: string
}

export interface ClassSchedule {
  /** 0 = Sunday … 6 = Saturday */
  day: number
  startTime: string
  endTime: string
}

export interface CourseSection {
  id: string
  courseId: string
  /** e.g. "Group A" */
  name: string
  lecturerId: string
  classroomId: string
  academicYearId: string
  semesterId: string
  capacity: number
  schedule: ClassSchedule[]
  requiresApproval: boolean
  isArchived: boolean
  createdAt: string
}

export type EnrolmentStatus =
  | 'pending'
  | 'enrolled'
  | 'rejected'
  | 'suspended'
  | 'withdrawn'

export interface ClassEnrolment {
  id: string
  courseSectionId: string
  studentId: string
  status: EnrolmentStatus
  source: 'invitation' | 'admin' | 'lecturer'
  requestedAt: string
  decidedAt?: string
  decidedById?: string
  note?: string
}

export interface EnrolmentInvitation {
  id: string
  courseSectionId: string
  lecturerId: string
  academicYearId: string
  semesterId: string
  /** Cryptographically random, URL-safe. One per class. */
  token: string
  enrolmentDeadline: string
  isActive: boolean
  revokedAt?: string
  createdAt: string
  expiresAt: string
  viewCount: number
}

/* ------------------------------------------------------------------ */
/* Infrastructure                                                      */
/* ------------------------------------------------------------------ */

export interface Classroom {
  id: string
  code: string
  name: string
  building: string
  capacity: number
  createdAt: string
}

export type BeaconStatus = 'registered' | 'active' | 'inactive' | 'revoked'

export interface Beacon {
  id: string
  /** Permanent hardware identity — never changes when classrooms change. */
  deviceId: string
  name: string
  hardware: string
  status: BeaconStatus
  batteryLevel: number | null
  bleAdvertising: boolean
  wifiConnected: boolean
  lastSeenAt: string | null
  currentClassroomId: string | null
  createdAt: string
}

/* ------------------------------------------------------------------ */
/* Attendance                                                          */
/* ------------------------------------------------------------------ */

export type SessionStatus = 'active' | 'paused' | 'ended' | 'expired'

export interface AttendanceSession {
  id: string
  courseSectionId: string
  classroomId: string
  beaconId: string
  lecturerId: string
  status: SessionStatus
  startsAt: string
  endsAt: string
  durationMinutes: number
  /** Rotating QR token — short-lived, never a permanent secret. */
  qrToken: string
  qrTokenVersion: number
  qrExpiresAt: string
  createdAt: string
  endedAt?: string
}

export type AttendanceStatus = 'present' | 'failed' | 'pending'

/** How the student's identity was proven for this record. */
export type FaceVerificationMethod = 'face' | 'alternative'

/**
 * Face result attached to a confirmed record. Only written by
 * `services/biometrics.ts` after the service — not the UI — has ruled.
 */
export interface FaceVerification {
  verified: boolean
  method: FaceVerificationMethod
  /** 0–100 similarity against the enrolled template. */
  similarity: number
  /** Threshold that was in force when the decision was made. */
  threshold: number
  /** Server-authoritative decision time. */
  verifiedAt: string
  /** 1-based attempt counter within the session. */
  attemptNo: number
}

export interface AttendanceRecord {
  id: string
  session_id: string
  courseSectionId: string
  studentId: string
  status: AttendanceStatus
  /** Server-authoritative timestamp — never taken from the client. */
  recordedAt: string
  reference: string
  verificationMethod: 'ble-simulated' | 'ble-native'
  beaconDeviceId: string
  rssi: number | null
  /** Absent on records created before the biometrics layer shipped. */
  faceVerification?: FaceVerification
}

/* ------------------------------------------------------------------ */
/* Biometrics — facial verification (third attendance layer)           */
/* ------------------------------------------------------------------ */

export type FaceEnrolmentStatus = 'not_enrolled' | 'enrolled' | 'revoked'

/** Informed-consent record kept with the enrolment, per consent version. */
export interface BiometricConsent {
  granted: boolean
  /** Consent notice version the student accepted (or refused). */
  version: string
  /** When consent was granted — absent when the student declined. */
  grantedAt?: string
  /** Purpose clause shown verbatim in the consent notice. */
  purpose: string
  /** Set when the student declines and takes the alternative path. */
  declinedAt?: string
}

/**
 * Student-facing enrolment record. Contains NO biometric payload — the
 * descriptor lives in the protected `biometricTemplates` collection.
 */
export interface FaceEnrolment {
  id: string
  studentId: string
  status: FaceEnrolmentStatus
  consent: BiometricConsent
  enrolledAt?: string
  /** Last time the template was replaced (re-enrolment). */
  updatedAt?: string
  /** Quality-passed samples averaged into the template. */
  sampleCount: number
  /** Average capture quality, 0–100, at enrolment time. */
  qualityScore: number
  /** Reference into the protected template store. */
  templateId?: string
}

/**
 * Protected biometric template store.
 *
 * Deliberately a separate collection that no UI query selects — only the
 * service layer reads it, and only to compare a live descriptor.
 *
 * Honest status: `payload` is obfuscated (not encrypted) by this frontend
 * build. The backend must store templates AES-256-GCM encrypted, in a
 * dedicated store with its own access controls — never in profile records
 * and never in a publicly readable location. See docs/BIOMETRICS.md.
 */
export interface BiometricTemplate {
  id: string
  studentId: string
  faceEnrolmentId: string
  /** 128-D descriptor, encoded + obfuscated. Never rendered by any screen. */
  payload: string
  /** Obfuscation scheme tag — stands in for AES-256-GCM at rest. */
  scheme: string
  /** face-api model family the descriptor came from. */
  modelVersion: string
  createdAt: string
  updatedAt: string
  revokedAt?: string
}

export type FaceAttemptOutcome = 'pass' | 'fail' | 'rate_limited' | 'manual_approved'

/** Auditable record of one verification decision. Never stores imagery. */
export interface FaceAttempt {
  id: string
  sessionId: string
  studentId: string
  outcome: FaceAttemptOutcome
  /** 0–100 similarity that was measured. */
  similarity: number
  /** Threshold in force at decision time. */
  threshold: number
  liveness: 'pass' | 'fail' | 'unknown'
  /** Short, student-safe reason. */
  reason: string
  /** 1-based attempt number within the session. */
  attemptNo: number
  /** Who decided: 'service' or an actor id for a manual approval. */
  decidedBy: string
  createdAt: string
}

/** Live progress of one student through the verification stages. */
export type CheckInStage =
  | 'waiting'
  | 'qr'
  | 'beacon'
  | 'face_pending'
  | 'identity'
  | 'confirmed'
  | 'failed'

/**
 * Per-session, per-student stage row. This is what the lecturer's live
 * table renders — never biometric payloads or comparison detail.
 */
export interface CheckIn {
  id: string
  sessionId: string
  studentId: string
  stage: CheckInStage
  /** Face verification attempts spent in this session. */
  attemptCount: number
  qrVerifiedAt?: string
  beaconVerifiedAt?: string
  faceVerifiedAt?: string
  confirmedAt?: string
  failedAt?: string
  failureReason?: string
  /** Set when the student asked for a staff-assisted identity check. */
  alternativeRequestedAt?: string
  updatedAt: string
}

/** Administrator-tunable verification policy. */
export interface BiometricSettings {
  /** Master switch for the face layer. */
  enabled: boolean
  /** Version of the consent notice presented at enrolment. */
  consentVersion: string
  /** Minimum 0–100 similarity for a pass. */
  minSimilarity: number
  /** Failed attempts allowed per student per session before lockout. */
  maxAttemptsPerSession: number
  /** Require a liveness challenge to pass. */
  livenessRequired: boolean
  /** Whether the non-biometric alternative is offered. */
  alternativeAllowed: boolean
  /** How the alternative is handled, shown to students. */
  alternativeNote: string
  /** Days face-attempt audit rows are retained. */
  retentionDays: number
}

/* ------------------------------------------------------------------ */
/* Support                                                             */
/* ------------------------------------------------------------------ */

export type NotificationType =
  | 'session_started'
  | 'session_ended'
  | 'enrolment_requested'
  | 'enrolment_approved'
  | 'enrolment_rejected'
  | 'attendance_confirmed'
  | 'attendance_failed'
  | 'beacon_offline'
  | 'system'

export interface AppNotification {
  id: string
  userId: string
  role: Role
  type: NotificationType
  title: string
  body: string
  read: boolean
  createdAt: string
  href?: string
}

export interface AuditLogEntry {
  id: string
  actorId: string
  actorRole: Role
  actorName: string
  action: string
  entity: string
  entityId: string
  detail: string
  createdAt: string
}

export interface SystemSettings {
  institutionName: string
  institutionTagline: string
  logoUploaded: boolean
  academicYearId: string
  semesterId: string
  defaultDurationMinutes: number
  qrExpiryMinutes: number
  requiresEnrolmentApproval: boolean
  attendanceWindowSizeMinutes: number
  minRssi: number
  setupComplete: boolean
  biometric: BiometricSettings
}

/* ------------------------------------------------------------------ */
/* Session-scoped view models                                          */
/* ------------------------------------------------------------------ */

/** A class with everything the dashboard needs in one read. */
export interface ClassView {
  section: CourseSection
  course: Course
  lecturer: Lecturer
  classroom: Classroom
  enrolledCount: number
  pendingCount: number
  rejectedCount: number
  withdrawnCount: number
  attendanceRate: number
  totalSessions: number
  sessionsAttended: number
  nextClassAt: string | null
  invitation: EnrolmentInvitation | null
}

/** Student-facing projection of a class. */
export interface StudentClassView {
  section: CourseSection
  course: Course
  lecturer: Lecturer
  classroom: Classroom
  enrolment: ClassEnrolment
  attendanceRate: number
  totalSessions: number
  attended: number
  missed: number
}
