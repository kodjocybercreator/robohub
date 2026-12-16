/**
 * The state an anonymous visitor may receive.
 *
 * `GET /api/state` needs a session; the public pages (landing, sign-in, and the
 * enrolment link at `/enrol/:token`) do not have one. This module builds the
 * smallest shape those pages can render:
 *
 *   kept   settings, academic years, semesters, courses, sections, classrooms,
 *          lecturers (names only) and active invitations
 *   cut    the student roster, staff accounts, attendance history, sessions,
 *          check-in state, biometric rows, notifications, audit trail
 *
 * Dropping the roster is the point: matching an index number to a name happens
 * on the server (`POST /api/enrolments/join`), so the browser never downloads
 * 13 000 names to enrol one student.
 */
import type { Database } from '@/store/db'

/** Only links a student can still use are published. */
function usableInvitations(db: Database): Database['invitations'] {
  const now = Date.now()
  return db.invitations.filter(
    (invitation) =>
      invitation.isActive &&
      !invitation.revokedAt &&
      new Date(invitation.expiresAt).getTime() > now,
  )
}

export function toPublicState(db: Database): Database {
  return {
    version: db.version,
    settings: db.settings,
    academicYears: db.academicYears,
    semesters: db.semesters,
    courses: db.courses,
    sections: db.sections,
    classrooms: db.classrooms,
    // A class summary names its lecturer; the address is not part of that.
    lecturers: db.lecturers.map((lecturer) => ({ ...lecturer, email: '' })),
    invitations: usableInvitations(db),
    users: [],
    students: [],
    enrolments: [],
    beacons: [],
    sessions: [],
    records: [],
    notifications: [],
    audit: [],
    faceEnrolments: [],
    biometricTemplates: [],
    faceAttempts: [],
    checkIns: [],
  }
}
