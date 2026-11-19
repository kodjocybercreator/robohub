/**
 * Stage C — the RPC method registry.
 *
 * Every entry maps one wire method (`admin.settingsUpdate`) onto the service
 * function that already implements it (`saveSettings` in `src/services/admin.ts`).
 * Nothing here re-implements domain logic: the registry only
 *
 *   1. decides who may call the method (permission and/or role),
 *   2. normalises the one JSON argument object into the service's input shape,
 *      refusing anything that is not exactly what the service expects,
 *   3. supplies the server's own `Actor` — never a client-declared one.
 *
 * Wire contract (implemented in `./routes.ts`):
 *
 *   POST /api/rpc/:method      body: <one JSON object, method arguments>
 *   → 200 { ok: true, result: <service return value, secrets stripped> }
 *   → 400 { error: 'human readable' }          bad input / refused by the service
 *   → 403 { error: 'human readable' }          authorisation refusal
 *   → 404 { error: 'Unknown RPC method.' }
 *   → 500 { error: 'Internal server error.' }  logged, never a driver message
 *
 * Adding a method: find the exported mutator in `src/services/*`, add one entry
 * below with its permission (or role list), and read the arguments explicitly.
 * If the service has no ownership check of its own (several do not), enforce it
 * here — the SPA's button-hiding is not authorisation.
 *
 * Permission vs roles: `permission` is preferred, because `can()` in
 * `src/store/permissions.ts` is the single access matrix the SPA already uses.
 * A few actions are legitimately shared by the lecturer and administrator
 * scopes without a permission the matrix grants both (enrolment decisions and
 * invitation links), so those entries declare `roles` instead. When an entry
 * carries both, both are enforced.
 */
import { normaliseIndexNumber } from '@/data/roster'
import {
  createAcademicYear as addAcademicYear,
  createClassroom as addClassroom,
  createCourse as addCourse,
  createLecturer as addLecturer,
  createSection as addSection,
  createSemester as addSemester,
  createStudent as addStudent,
  deleteClassroom as removeClassroom,
  registerBeacon as addBeacon,
  resetStudentPin,
  revokeBeacon,
  saveSettings as writeSettings,
  setCurrentAcademicYear,
  setCurrentSemester,
  setUserStatus,
  updateBeacon as editBeacon,
  updateClassroom as editClassroom,
  updateCourse as editCourse,
  updateLecturer as editLecturer,
  updateSection as editSection,
  updateStudent as editStudent,
} from '@/services/admin'
import { recordAttendance } from '@/services/attendance'
import {
  advanceCheckIn,
  approveAlternativeVerification,
  declineFaceEnrolment,
  deleteFaceTemplate,
  purgeExpiredAttempts,
  requestAlternativeVerification,
  setBiometricSettings,
} from '@/services/biometrics'
import {
  createLecturerClass,
  setLecturerClassArchived,
  updateLecturerClass,
} from '@/services/classes'
import type { Actor } from '@/services/core'
import { ServiceError } from '@/services/core'
import {
  decideEnrolment,
  enrolStudent,
  generateInvitation,
  replaceInvitation,
  revokeInvitation,
  setEnrolmentDeadline,
} from '@/services/enrolments'
import { clearRead, markAllRead, markRead } from '@/services/notifications'
import { extendSession, rotateQrToken, setSessionStatus, startSession } from '@/services/sessions'
import type { Database } from '@/store/db'
import type { Permission } from '@/store/permissions'
import type {
  AttendanceSession,
  BiometricSettings,
  BeaconStatus,
  CheckInStage,
  AccountStatus,
  EnrolmentStatus,
  SystemSettings,
  User,
} from '@/store/types'
import type { ClassSchedule, Role } from '@/store/types'

/* ------------------------------------------------------------------ */
/* Contract                                                            */
/* ------------------------------------------------------------------ */

export interface RpcMethod {
  /** Permission the caller's role must hold — checked server-side with `can()`. */
  permission?: Permission
  /** Roles allowed to call it, for actions the matrix shares across scopes. */
  roles?: Role[]
  /** The service mutator, run against a hydrated draft inside a transaction. */
  run: (db: Database, args: unknown, actor: Actor) => unknown | Promise<unknown>
}

/* ------------------------------------------------------------------ */
/* Argument reading — the only untrusted input on this path            */
/* ------------------------------------------------------------------ */

type Args = Record<string, unknown>

/** Method arguments arrive as exactly one JSON object; absent means `{}`. */
function argObject(args: unknown): Args {
  if (args === undefined || args === null) return {}
  if (typeof args !== 'object' || Array.isArray(args)) {
    throw new ServiceError('Arguments must be a JSON object.')
  }
  return args as Args
}

function requiredString(args: Args, key: string, label: string, maxLength = 200): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) throw new ServiceError(`${label} is required.`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new ServiceError(`${label} is too long.`)
  return trimmed
}

function optionalString(
  args: Args,
  key: string,
  label: string,
  maxLength = 200,
): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new ServiceError(`${label} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new ServiceError(`${label} is too long.`)
  return trimmed
}

function requiredId(args: Args, key: string, label: string): string {
  return requiredString(args, key, label, 80)
}

function requiredInteger(
  args: Args,
  key: string,
  label: string,
  min: number,
  max: number,
): number {
  const value = args[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ServiceError(`${label} must be a whole number.`)
  }
  if (value < min || value > max) {
    throw new ServiceError(`${label} must be between ${min} and ${max}.`)
  }
  return value
}

function optionalInteger(
  args: Args,
  key: string,
  label: string,
  min: number,
  max: number,
): number | undefined {
  if (args[key] === undefined || args[key] === null) return undefined
  return requiredInteger(args, key, label, min, max)
}

function requiredBoolean(args: Args, key: string, label: string): boolean {
  const value = args[key]
  if (typeof value !== 'boolean') throw new ServiceError(`${label} must be true or false.`)
  return value
}

function optionalBoolean(args: Args, key: string, label: string): boolean | undefined {
  if (args[key] === undefined || args[key] === null) return undefined
  return requiredBoolean(args, key, label)
}

function oneOf<T extends string>(value: string, allowed: readonly T[], label: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ServiceError(`${label} must be one of: ${allowed.join(', ')}.`)
  }
  return value as T
}

function requiredEnum<T extends string>(
  args: Args,
  key: string,
  label: string,
  allowed: readonly T[],
): T {
  return oneOf(requiredString(args, key, label, 40), allowed, label)
}

/** `ClassSchedule[]` — the timetable a class section carries. */
function optionalSchedule(args: Args, key: string, label: string): ClassSchedule[] | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new ServiceError(`${label} must be a list of time slots.`)
  if (value.length > 20) throw new ServiceError(`${label} has too many time slots.`)
  return value.map((slot) => {
    if (typeof slot !== 'object' || slot === null) {
      throw new ServiceError(`${label} has a malformed time slot.`)
    }
    const entry = slot as Args
    const day = requiredInteger(entry, 'day', 'Weekday', 0, 6)
    const startTime = requiredString(entry, 'startTime', 'Start time', 5)
    const endTime = requiredString(entry, 'endTime', 'End time', 5)
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      throw new ServiceError('Start and end times must look like 09:00.')
    }
    return { day, startTime, endTime }
  })
}

/** An ISO-8601 timestamp (or `YYYY-MM-DD`) the service can store as a date. */
function optionalTimestamp(args: Args, key: string, label: string): string | undefined {
  const value = optionalString(args, key, label, 40)
  if (value === undefined) return undefined
  if (Number.isNaN(new Date(value).getTime())) throw new ServiceError(`${label} is not a valid date.`)
  return value
}

/* ------------------------------------------------------------------ */
/* Draft lookups — the server's own state, never the client's          */
/* ------------------------------------------------------------------ */

/** The lecturer profile behind the signed-in user (sections reference `lec_…`). */
function ownLecturerId(db: Database, actor: Actor): string {
  const lecturer =
    db.lecturers.find((row) => row.userId === actor.id) ??
    db.lecturers.find((row) => row.id === actor.id)
  if (!lecturer) throw new ServiceError('Your lecturer profile could not be found.', 'forbidden')
  return lecturer.id
}

/** The student profile behind the signed-in user (a student session carries it). */
function ownStudentId(db: Database, actor: Actor): string {
  const student =
    db.students.find((row) => row.userId === actor.id) ??
    db.students.find((row) => row.id === actor.id)
  if (!student) throw new ServiceError('Your student record could not be found.', 'forbidden')
  return student.id
}

function requireSection(db: Database, sectionId: string) {
  const section = db.sections.find((row) => row.id === sectionId)
  if (!section) throw new ServiceError('Class not found.')
  return section
}

function requireSession(db: Database, sessionId: string) {
  const session = db.sessions.find((row) => row.id === sessionId)
  if (!session) throw new ServiceError('Session not found.')
  return session
}

/**
 * Lecturer scope: a lecturer may only touch their own sections; administrators
 * may touch any. `generateInvitation`/`decideEnrolment` do not check this
 * themselves, so the registry is where the boundary is drawn.
 */
function requireSectionAccess(db: Database, sectionId: string, actor: Actor): void {
  const section = requireSection(db, sectionId)
  if (actor.role !== 'lecturer') return
  if (section.lecturerId !== ownLecturerId(db, actor)) {
    throw new ServiceError('You can only manage your own classes.', 'forbidden')
  }
}

function requireSessionAccess(db: Database, session: AttendanceSession, actor: Actor): void {
  if (actor.role !== 'lecturer') return
  if (session.lecturerId !== ownLecturerId(db, actor)) {
    throw new ServiceError('You do not control this session.', 'forbidden')
  }
}

/* ------------------------------------------------------------------ */
/* Authorisation-refusal detection                                     */
/* ------------------------------------------------------------------ */

/**
 * `ServiceError` carries an optional `code`, but the service layer currently
 * throws the default `'error'` for ownership refusals (session/class ownership,
 * assisted-check approval). Those refusals must answer 403, not 400, so this
 * list names them explicitly. A refusal that is re-worded falls back to 400 —
 * the operation still fails, only the status changes.
 */
const FORBIDDEN_CODES = new Set(['forbidden', 'unauthorised', 'unauthorized', 'not-authorised'])
const FORBIDDEN_MESSAGES = new Set([
  'You are not authorised for this class.',
  'You do not control this session.',
  'You can only change your own classes.',
  'Only a lecturer or administrator can approve an assisted check.',
])

export function isAuthorisationRefusal(error: ServiceError): boolean {
  return FORBIDDEN_CODES.has(error.code) || FORBIDDEN_MESSAGES.has(error.message)
}

/* ------------------------------------------------------------------ */
/* The table                                                           */
/* ------------------------------------------------------------------ */

export const RPC_METHODS: Record<string, RpcMethod> = {
  /* ----------------------------- attendance ----------------------------- */

  /**
   * A student's own check-in (QR + PIN + beacon). The service re-runs every
   * check against the server's draft and stamps the record with server time, so
   * nothing here trusts the caller beyond the evidence it supplies.
   */
  'attendance.record': {
    permission: 'student.attendance.mark',
    run: (db, args, actor) => {
      const input = argObject(args)
      const token = requiredString(input, 'token', 'Attendance token', 200)
      const universityId = requiredString(input, 'universityId', 'University ID', 64)
      const pin = optionalString(input, 'pin', 'PIN', 128)
      const ble = bleProbe(input.ble)

      // Least privilege: a student may only mark their own attendance. The PIN
      // is proof of identity, not a licence to act for a classmate.
      if (actor.role === 'student') {
        const own = ownStudentId(db, actor)
        const target = db.students.find(
          (row) => normaliseIndexNumber(row.universityId) === normaliseIndexNumber(universityId),
        )
        if (target && target.id !== own) {
          throw new ServiceError('You can only mark your own attendance.', 'forbidden')
        }
      }

      return recordAttendance(
        db,
        { token, universityId, ble, ...(pin === undefined ? {} : { pin }) },
        actor,
      )
    },
  },

  /**
   * Move a student's live-check-in badge forward (QR scanned, beacon heard…).
   *
   * Cosmetic by design: it never writes an attendance record. `identity` and
   * `confirmed` are refused because those stages mean "the face check passed"
   * and only `verifyFace` / `approveAlternativeVerification` / `recordAttendance`
   * may assert that — a client must not be able to declare it.
   */
  'attendance.advanceCheckIn': {
    run: (db, args, actor) => {
      const input = argObject(args)
      const sessionId = requiredId(input, 'sessionId', 'Session id')
      const studentId = requiredId(input, 'studentId', 'Student id')
      const stage = requiredEnum<CheckInStage>(input, 'stage', 'Stage', [
        'waiting',
        'qr',
        'beacon',
        'face_pending',
        'failed',
      ])
      const reason = optionalString(input, 'reason', 'Reason', 200)

      requireSession(db, sessionId)
      if (!db.students.some((row) => row.id === studentId)) {
        throw new ServiceError('Student not found.')
      }
      if (actor.role === 'student' && studentId !== ownStudentId(db, actor)) {
        throw new ServiceError('You can only update your own check-in.', 'forbidden')
      }

      return advanceCheckIn(db, { sessionId, studentId, stage, ...(reason ? { reason } : {}) })
    },
  },

  /** A student asks for a staff-assisted identity check instead of a face scan. */
  'attendance.requestAlternative': {
    roles: ['student'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const sessionId = requiredId(input, 'sessionId', 'Session id')
      requireSession(db, sessionId)
      return requestAlternativeVerification(
        db,
        { sessionId, studentId: ownStudentId(db, actor) },
        actor,
      )
    },
  },

  /** A lecturer/admin confirms a student in person (releases the face gate). */
  'attendance.approveAlternative': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const sessionId = requiredId(input, 'sessionId', 'Session id')
      const studentId = requiredId(input, 'studentId', 'Student id')
      const session = requireSession(db, sessionId)
      requireSessionAccess(db, session, actor)
      if (!db.students.some((row) => row.id === studentId)) {
        throw new ServiceError('Student not found.')
      }
      approveAlternativeVerification(db, { sessionId, studentId }, actor)
      return { sessionId, studentId }
    },
  },

  /* ------------------------------ sessions ------------------------------ */

  'sessions.start': {
    permission: 'lecturer.sessions.start',
    run: (db, args, actor) => {
      const input = argObject(args)
      const courseSectionId = requiredId(input, 'courseSectionId', 'Class')
      const classroomId = requiredId(input, 'classroomId', 'Classroom')
      const beaconId = requiredId(input, 'beaconId', 'Beacon')
      const durationMinutes =
        optionalInteger(input, 'durationMinutes', 'Duration', 5, 180) ??
        db.settings.defaultDurationMinutes
      return startSession(
        db,
        { courseSectionId, classroomId, beaconId, durationMinutes },
        actor,
      )
    },
  },

  /** Pause, resume or end a live session. */
  'sessions.setStatus': {
    permission: 'lecturer.sessions.control',
    run: (db, args, actor) => {
      const input = argObject(args)
      const sessionId = requiredId(input, 'sessionId', 'Session id')
      const status = requiredEnum(input, 'status', 'Status', ['active', 'paused', 'ended'])
      return setSessionStatus(db, sessionId, status, actor)
    },
  },

  'sessions.extend': {
    permission: 'lecturer.sessions.control',
    run: (db, args, actor) => {
      const input = argObject(args)
      const sessionId = requiredId(input, 'sessionId', 'Session id')
      const minutes = requiredInteger(input, 'minutes', 'Minutes', 1, 180)
      return extendSession(db, sessionId, minutes, actor)
    },
  },

  'sessions.rotateQr': {
    permission: 'lecturer.sessions.control',
    run: (db, args, actor) => {
      const sessionId = requiredId(argObject(args), 'sessionId', 'Session id')
      return rotateQrToken(db, sessionId, actor)
    },
  },

  /* ----------------------------- enrolments ----------------------------- */

  /** A signed-in student joins the class behind an invitation token. */
  'enrolments.join': {
    permission: 'student.enrol.request',
    run: (db, args, actor) => {
      const token = requiredString(argObject(args), 'token', 'Invitation token', 200)
      return enrolStudent(db, token, ownStudentId(db, actor), actor)
    },
  },

  /** Approve, reject, suspend or withdraw an enrolment request. */
  'enrolments.decide': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const enrolmentId = requiredId(input, 'enrolmentId', 'Enrolment id')
      const status = requiredEnum<Exclude<EnrolmentStatus, 'pending'>>(
        input,
        'status',
        'Status',
        ['enrolled', 'rejected', 'suspended', 'withdrawn'],
      )
      const note = optionalString(input, 'note', 'Note', 300)

      const enrolment = db.enrolments.find((row) => row.id === enrolmentId)
      if (!enrolment) throw new ServiceError('Enrolment record not found.')
      requireSectionAccess(db, enrolment.courseSectionId, actor)

      return decideEnrolment(db, enrolmentId, status, actor, note)
    },
  },

  'enrolments.invite': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const sectionId = requiredId(input, 'sectionId', 'Class')
      const deadlineDays = optionalInteger(input, 'deadlineDays', 'Deadline', 1, 365) ?? 30
      requireSectionAccess(db, sectionId, actor)
      return generateInvitation(db, sectionId, actor, deadlineDays)
    },
  },

  'enrolments.inviteReplace': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const sectionId = requiredId(input, 'sectionId', 'Class')
      const deadlineDays = optionalInteger(input, 'deadlineDays', 'Deadline', 1, 365) ?? 30
      requireSectionAccess(db, sectionId, actor)
      return replaceInvitation(db, sectionId, actor, deadlineDays)
    },
  },

  'enrolments.inviteRevoke': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const invitationId = requiredId(input, 'invitationId', 'Invitation id')
      const reason = optionalString(input, 'reason', 'Reason', 200)

      const invitation = db.invitations.find((row) => row.id === invitationId)
      if (!invitation) throw new ServiceError('Enrolment link not found.')
      requireSectionAccess(db, invitation.courseSectionId, actor)

      revokeInvitation(db, invitationId, actor, reason)
      return { invitationId }
    },
  },

  'enrolments.inviteDeadline': {
    roles: ['lecturer', 'admin', 'super_admin'],
    run: (db, args, actor) => {
      const input = argObject(args)
      const invitationId = requiredId(input, 'invitationId', 'Invitation id')
      const deadline = optionalTimestamp(input, 'deadline', 'Deadline')
      if (!deadline) throw new ServiceError('Deadline is required.')

      const invitation = db.invitations.find((row) => row.id === invitationId)
      if (!invitation) throw new ServiceError('Enrolment link not found.')
      requireSectionAccess(db, invitation.courseSectionId, actor)

      setEnrolmentDeadline(db, invitationId, deadline, actor)
      return { invitationId, deadline }
    },
  },

  /* ------------------------------- classes ------------------------------ */

  /** A lecturer adds a class they teach (owning it, by construction). */
  'classes.create': {
    permission: 'lecturer.classes.edit',
    run: (db, args, actor) => {
      const input = lecturerClassInput(argObject(args))
      return createLecturerClass(db, input, ownLecturerId(db, actor), actor)
    },
  },

  'classes.update': {
    permission: 'lecturer.classes.edit',
    run: (db, args, actor) => {
      const raw = argObject(args)
      const sectionId = requiredId(raw, 'sectionId', 'Class')
      const input = lecturerClassInput(raw)
      return updateLecturerClass(db, sectionId, input, ownLecturerId(db, actor), actor)
    },
  },

  'classes.archive': {
    permission: 'lecturer.classes.edit',
    run: (db, args, actor) => {
      const input = argObject(args)
      const sectionId = requiredId(input, 'sectionId', 'Class')
      const archived = requiredBoolean(input, 'archived', 'Archived')
      return setLecturerClassArchived(db, sectionId, archived, ownLecturerId(db, actor), actor)
    },
  },

  /* Admin course/section management. */

  'classes.courseCreate': {
    permission: 'admin.courses',
    run: (db, args, actor) => {
      const input = argObject(args)
      const description = optionalString(input, 'description', 'Description', 1000)
      return addCourse(
        db,
        {
          code: requiredString(input, 'code', 'Course code', 20),
          title: requiredString(input, 'title', 'Course title', 160),
          creditHours: requiredInteger(input, 'creditHours', 'Credit hours', 1, 12),
          ...(description === undefined ? {} : { description }),
          leadLecturerId: requiredId(input, 'leadLecturerId', 'Lead lecturer'),
        },
        actor,
      )
    },
  },

  'classes.courseUpdate': {
    permission: 'admin.courses',
    run: (db, args, actor) => {
      const input = argObject(args)
      const courseId = requiredId(input, 'courseId', 'Course')
      const patch: Parameters<typeof editCourse>[2] = {}
      const title = optionalString(input, 'title', 'Course title', 160)
      if (title !== undefined) patch.title = title
      const creditHours = optionalInteger(input, 'creditHours', 'Credit hours', 1, 12)
      if (creditHours !== undefined) patch.creditHours = creditHours
      const description = optionalString(input, 'description', 'Description', 1000)
      if (description !== undefined) patch.description = description
      const leadLecturerId = optionalString(input, 'leadLecturerId', 'Lead lecturer', 80)
      if (leadLecturerId !== undefined) patch.leadLecturerId = leadLecturerId
      return editCourse(db, courseId, patch, actor)
    },
  },

  'classes.sectionCreate': {
    permission: 'admin.sections',
    run: (db, args, actor) => {
      const input = argObject(args)
      return addSection(
        db,
        {
          courseId: requiredId(input, 'courseId', 'Course'),
          name: requiredString(input, 'name', 'Section name', 80),
          lecturerId: requiredId(input, 'lecturerId', 'Lecturer'),
          classroomId: requiredId(input, 'classroomId', 'Classroom'),
          capacity: requiredInteger(input, 'capacity', 'Capacity', 1, 2000),
          schedule: optionalSchedule(input, 'schedule', 'Timetable') ?? [],
          requiresApproval: requiredBoolean(input, 'requiresApproval', 'Requires approval'),
        },
        actor,
      )
    },
  },

  'classes.sectionUpdate': {
    permission: 'admin.sections',
    run: (db, args, actor) => {
      const input = argObject(args)
      const sectionId = requiredId(input, 'sectionId', 'Section')
      const patch: Parameters<typeof editSection>[2] = {}
      const courseId = optionalString(input, 'courseId', 'Course', 80)
      if (courseId !== undefined) patch.courseId = courseId
      const name = optionalString(input, 'name', 'Section name', 80)
      if (name !== undefined) patch.name = name
      const lecturerId = optionalString(input, 'lecturerId', 'Lecturer', 80)
      if (lecturerId !== undefined) patch.lecturerId = lecturerId
      const classroomId = optionalString(input, 'classroomId', 'Classroom', 80)
      if (classroomId !== undefined) patch.classroomId = classroomId
      const capacity = optionalInteger(input, 'capacity', 'Capacity', 1, 2000)
      if (capacity !== undefined) patch.capacity = capacity
      const schedule = optionalSchedule(input, 'schedule', 'Timetable')
      if (schedule !== undefined) patch.schedule = schedule
      const requiresApproval = optionalBoolean(input, 'requiresApproval', 'Requires approval')
      if (requiresApproval !== undefined) patch.requiresApproval = requiresApproval
      const isArchived = optionalBoolean(input, 'isArchived', 'Archived')
      if (isArchived !== undefined) patch.isArchived = isArchived
      return editSection(db, sectionId, patch, actor)
    },
  },

  /* -------------------------------- admin ------------------------------- */

  'admin.studentCreate': {
    permission: 'admin.students',
    run: (db, args, actor) => {
      const input = argObject(args)
      return addStudent(
        db,
        {
          universityId: requiredString(input, 'universityId', 'University ID', 64),
          fullName: requiredString(input, 'fullName', 'Full name', 160),
          universityEmail: optionalString(input, 'universityEmail', 'University email', 320) ?? '',
          programme: optionalString(input, 'programme', 'Programme', 160) ?? '',
          department: optionalString(input, 'department', 'Department', 160) ?? '',
          level: optionalInteger(input, 'level', 'Level', 100, 900) ?? 100,
        },
        actor,
      )
    },
  },

  'admin.studentUpdate': {
    permission: 'admin.students',
    run: (db, args, actor) => {
      const input = argObject(args)
      const studentId = requiredId(input, 'studentId', 'Student')
      const patch: Parameters<typeof editStudent>[2] = {}
      const universityId = optionalString(input, 'universityId', 'University ID', 64)
      if (universityId !== undefined) patch.universityId = universityId
      const fullName = optionalString(input, 'fullName', 'Full name', 160)
      if (fullName !== undefined) patch.fullName = fullName
      const universityEmail = optionalString(input, 'universityEmail', 'University email', 320)
      if (universityEmail !== undefined) patch.universityEmail = universityEmail
      const programme = optionalString(input, 'programme', 'Programme', 160)
      if (programme !== undefined) patch.programme = programme
      const department = optionalString(input, 'department', 'Department', 160)
      if (department !== undefined) patch.department = department
      const level = optionalInteger(input, 'level', 'Level', 100, 900)
      if (level !== undefined) patch.level = level
      const status = optionalString(input, 'status', 'Status', 20)
      if (status !== undefined) {
        patch.status = oneOf<AccountStatus>(status, ['active', 'inactive', 'suspended'], 'Status')
      }
      return editStudent(db, studentId, patch, actor)
    },
  },

  'admin.studentResetPin': {
    permission: 'admin.students',
    run: async (db, args, actor) => {
      const input = argObject(args)
      const studentId = requiredId(input, 'studentId', 'Student')
      const pin = requiredString(input, 'pin', 'PIN', 12)
      if (!/^\d{4,12}$/.test(pin)) throw new ServiceError('PIN must be 4 to 12 digits.')
      await resetStudentPin(db, studentId, pin, actor)
      return { studentId }
    },
  },

  'admin.lecturerCreate': {
    permission: 'admin.lecturers',
    run: async (db, args, actor) => {
      const input = argObject(args)
      const password = optionalString(input, 'password', 'Password', 200)
      if (password !== undefined && password.length < 8) {
        throw new ServiceError('Password must be at least 8 characters.')
      }
      return addLecturer(
        db,
        {
          staffId: requiredString(input, 'staffId', 'Staff ID', 40),
          fullName: requiredString(input, 'fullName', 'Full name', 160),
          email: requiredString(input, 'email', 'Email address', 320),
          department: optionalString(input, 'department', 'Department', 160) ?? '',
        },
        actor,
        ...(password === undefined ? [] : [password]),
      )
    },
  },

  'admin.lecturerUpdate': {
    permission: 'admin.lecturers',
    run: (db, args, actor) => {
      const input = argObject(args)
      const lecturerId = requiredId(input, 'lecturerId', 'Lecturer')
      const patch: Parameters<typeof editLecturer>[2] = {}
      const staffId = optionalString(input, 'staffId', 'Staff ID', 40)
      if (staffId !== undefined) patch.staffId = staffId
      const fullName = optionalString(input, 'fullName', 'Full name', 160)
      if (fullName !== undefined) patch.fullName = fullName
      const department = optionalString(input, 'department', 'Department', 160)
      if (department !== undefined) patch.department = department
      const email = optionalString(input, 'email', 'Email address', 320)
      if (email !== undefined) patch.email = email
      const status = optionalString(input, 'status', 'Status', 20)
      if (status !== undefined) {
        patch.status = oneOf<AccountStatus>(status, ['active', 'inactive', 'suspended'], 'Status')
      }
      return editLecturer(db, lecturerId, patch, actor)
    },
  },

  /**
   * Institution rules. Only the keys the settings screen owns are accepted:
   * academic year/semester move through their own methods, and the biometric
   * policy through `admin.biometricUpdate` — never as a blind `settings` patch.
   */
  'admin.settingsUpdate': {
    permission: 'admin.settings',
    run: (db, args, actor) => {
      const input = argObject(args)
      const patch: Partial<SystemSettings> = {}
      const institutionName = optionalString(input, 'institutionName', 'Institution name', 160)
      if (institutionName !== undefined) patch.institutionName = institutionName
      const institutionTagline = optionalString(input, 'institutionTagline', 'Tagline', 200)
      if (institutionTagline !== undefined) patch.institutionTagline = institutionTagline
      const logoUploaded = optionalBoolean(input, 'logoUploaded', 'Logo uploaded')
      if (logoUploaded !== undefined) patch.logoUploaded = logoUploaded
      const defaultDurationMinutes = optionalInteger(
        input,
        'defaultDurationMinutes',
        'Default session length',
        5,
        180,
      )
      if (defaultDurationMinutes !== undefined) patch.defaultDurationMinutes = defaultDurationMinutes
      const qrExpiryMinutes = optionalInteger(input, 'qrExpiryMinutes', 'QR expiry', 1, 180)
      if (qrExpiryMinutes !== undefined) patch.qrExpiryMinutes = qrExpiryMinutes
      const requiresEnrolmentApproval = optionalBoolean(
        input,
        'requiresEnrolmentApproval',
        'Requires enrolment approval',
      )
      if (requiresEnrolmentApproval !== undefined) {
        patch.requiresEnrolmentApproval = requiresEnrolmentApproval
      }
      const attendanceWindowSizeMinutes = optionalInteger(
        input,
        'attendanceWindowSizeMinutes',
        'Attendance window',
        1,
        60,
      )
      if (attendanceWindowSizeMinutes !== undefined) {
        patch.attendanceWindowSizeMinutes = attendanceWindowSizeMinutes
      }
      const minRssi = optionalInteger(input, 'minRssi', 'Minimum signal strength', -120, 0)
      if (minRssi !== undefined) patch.minRssi = minRssi
      const setupComplete = optionalBoolean(input, 'setupComplete', 'Setup complete')
      if (setupComplete !== undefined) patch.setupComplete = setupComplete

      assertKnownKeys(input, SETTINGS_KEYS, 'setting')
      if (Object.keys(patch).length === 0) {
        throw new ServiceError('No supported setting was supplied.')
      }
      return writeSettings(db, patch, actor)
    },
  },

  'admin.biometricUpdate': {
    permission: 'admin.biometrics',
    run: (db, args, actor) => {
      const input = argObject(args)
      const patch: Partial<BiometricSettings> = {}
      const enabled = optionalBoolean(input, 'enabled', 'Face verification')
      if (enabled !== undefined) patch.enabled = enabled
      const consentVersion = optionalString(input, 'consentVersion', 'Consent version', 40)
      if (consentVersion !== undefined) patch.consentVersion = consentVersion
      const minSimilarity = optionalInteger(input, 'minSimilarity', 'Similarity threshold', 0, 100)
      if (minSimilarity !== undefined) patch.minSimilarity = minSimilarity
      const maxAttemptsPerSession = optionalInteger(
        input,
        'maxAttemptsPerSession',
        'Attempts per session',
        1,
        10,
      )
      if (maxAttemptsPerSession !== undefined) patch.maxAttemptsPerSession = maxAttemptsPerSession
      const livenessRequired = optionalBoolean(input, 'livenessRequired', 'Liveness check')
      if (livenessRequired !== undefined) patch.livenessRequired = livenessRequired
      const alternativeAllowed = optionalBoolean(input, 'alternativeAllowed', 'Alternative check')
      if (alternativeAllowed !== undefined) patch.alternativeAllowed = alternativeAllowed
      const alternativeNote = optionalString(input, 'alternativeNote', 'Alternative note', 1000)
      if (alternativeNote !== undefined) patch.alternativeNote = alternativeNote
      const retentionDays = optionalInteger(input, 'retentionDays', 'Retention', 7, 3650)
      if (retentionDays !== undefined) patch.retentionDays = retentionDays

      assertKnownKeys(input, BIOMETRIC_KEYS, 'biometric setting')
      if (Object.keys(patch).length === 0) {
        throw new ServiceError('No supported biometric setting was supplied.')
      }

      return setBiometricSettings(db, patch, actor)
    },
  },

  /** Retention policy in action: drop attempt rows older than `retentionDays`. */
  'admin.purgeExpiredAttempts': {
    permission: 'admin.biometrics',
    run: (db, _args, actor) => ({ removed: purgeExpiredAttempts(db, actor) }),
  },

  'admin.userStatus': {
    permission: 'admin.roles',
    run: (db, args, actor) => {
      const input = argObject(args)
      const userId = requiredId(input, 'userId', 'Account')
      const status = requiredEnum<User['status']>(input, 'status', 'Status', [
        'active',
        'inactive',
        'suspended',
      ])
      return setUserStatus(db, userId, status, actor)
    },
  },

  /* Classrooms, beacons, academic calendar — the rest of the admin surface. */

  'admin.classroomCreate': {
    permission: 'admin.classrooms',
    run: (db, args, actor) => {
      const input = argObject(args)
      return addClassroom(
        db,
        {
          code: requiredString(input, 'code', 'Room code', 20),
          name: requiredString(input, 'name', 'Room name', 80),
          building: optionalString(input, 'building', 'Building', 80) ?? '',
          capacity: requiredInteger(input, 'capacity', 'Capacity', 1, 2000),
        },
        actor,
      )
    },
  },

  'admin.classroomUpdate': {
    permission: 'admin.classrooms',
    run: (db, args, actor) => {
      const input = argObject(args)
      const classroomId = requiredId(input, 'classroomId', 'Classroom')
      const patch: Parameters<typeof editClassroom>[2] = {}
      const code = optionalString(input, 'code', 'Room code', 20)
      if (code !== undefined) patch.code = code
      const name = optionalString(input, 'name', 'Room name', 80)
      if (name !== undefined) patch.name = name
      const building = optionalString(input, 'building', 'Building', 80)
      if (building !== undefined) patch.building = building
      const capacity = optionalInteger(input, 'capacity', 'Capacity', 1, 2000)
      if (capacity !== undefined) patch.capacity = capacity
      return editClassroom(db, classroomId, patch, actor)
    },
  },

  'admin.classroomDelete': {
    permission: 'admin.classrooms',
    run: (db, args, actor) => {
      const classroomId = requiredId(argObject(args), 'classroomId', 'Classroom')
      removeClassroom(db, classroomId, actor)
      return { classroomId }
    },
  },

  'admin.beaconRegister': {
    permission: 'admin.devices',
    run: (db, args, actor) => {
      const input = argObject(args)
      const classroomId = optionalString(input, 'classroomId', 'Classroom', 80)
      return addBeacon(
        db,
        {
          deviceId: requiredString(input, 'deviceId', 'Device ID', 40),
          name: optionalString(input, 'name', 'Name', 80) ?? '',
          hardware: optionalString(input, 'hardware', 'Hardware', 80) ?? '',
          classroomId: classroomId ?? null,
        },
        actor,
      )
    },
  },

  'admin.beaconUpdate': {
    permission: 'admin.devices',
    run: (db, args, actor) => {
      const input = argObject(args)
      const beaconId = requiredId(input, 'beaconId', 'Beacon')
      const patch: Parameters<typeof editBeacon>[2] = {}
      const name = optionalString(input, 'name', 'Name', 80)
      if (name !== undefined) patch.name = name
      const hardware = optionalString(input, 'hardware', 'Hardware', 80)
      if (hardware !== undefined) patch.hardware = hardware
      const status = optionalString(input, 'status', 'Status', 20)
      if (status !== undefined) {
        patch.status = oneOf<BeaconStatus>(status, ['registered', 'active', 'inactive', 'revoked'], 'Status')
      }
      if ('classroomId' in input) {
        const classroomId = optionalString(input, 'classroomId', 'Classroom', 80)
        patch.classroomId = classroomId ?? null
      }
      if ('batteryLevel' in input) {
        const batteryLevel = optionalInteger(input, 'batteryLevel', 'Battery level', 0, 100)
        patch.batteryLevel = batteryLevel ?? null
      }
      const bleAdvertising = optionalBoolean(input, 'bleAdvertising', 'BLE advertising')
      if (bleAdvertising !== undefined) patch.bleAdvertising = bleAdvertising
      const wifiConnected = optionalBoolean(input, 'wifiConnected', 'Wi-Fi connected')
      if (wifiConnected !== undefined) patch.wifiConnected = wifiConnected
      return editBeacon(db, beaconId, patch, actor)
    },
  },

  'admin.beaconRevoke': {
    permission: 'admin.devices',
    run: (db, args, actor) => {
      const beaconId = requiredId(argObject(args), 'beaconId', 'Beacon')
      revokeBeacon(db, beaconId, actor)
      return { beaconId }
    },
  },

  'admin.yearCreate': {
    permission: 'admin.years',
    run: (db, args, actor) => {
      const input = argObject(args)
      const startDate = optionalTimestamp(input, 'startDate', 'Start date')
      const endDate = optionalTimestamp(input, 'endDate', 'End date')
      if (!startDate || !endDate) throw new ServiceError('Start and end dates are required.')
      return addAcademicYear(
        db,
        { name: requiredString(input, 'name', 'Year name', 40), startDate, endDate },
        actor,
      )
    },
  },

  'admin.yearSetCurrent': {
    permission: 'admin.years',
    run: (db, args, actor) => {
      const yearId = requiredId(argObject(args), 'yearId', 'Academic year')
      setCurrentAcademicYear(db, yearId, actor)
      return { yearId }
    },
  },

  'admin.semesterCreate': {
    permission: 'admin.years',
    run: (db, args, actor) => {
      const input = argObject(args)
      const startDate = optionalTimestamp(input, 'startDate', 'Start date')
      const endDate = optionalTimestamp(input, 'endDate', 'End date')
      if (!startDate || !endDate) throw new ServiceError('Start and end dates are required.')
      return addSemester(
        db,
        {
          academicYearId: requiredId(input, 'academicYearId', 'Academic year'),
          name: requiredEnum(input, 'name', 'Semester', [
            'First Semester',
            'Second Semester',
          ] as const),
          startDate,
          endDate,
        },
        actor,
      )
    },
  },

  'admin.semesterSetCurrent': {
    permission: 'admin.years',
    run: (db, args, actor) => {
      const semesterId = requiredId(argObject(args), 'semesterId', 'Semester')
      setCurrentSemester(db, semesterId, actor)
      return { semesterId }
    },
  },

  /* --------------------------- biometrics --------------------------- */

  /** A student withdraws facial consent (the documented alternative applies). */
  'biometrics.declineConsent': {
    roles: ['student'],
    run: (db, _args, actor) =>
      declineFaceEnrolment(db, { studentId: ownStudentId(db, actor) }, actor),
  },

  /** Secure deletion of the student's own stored template. */
  'biometrics.deleteTemplate': {
    roles: ['student'],
    run: (db, _args, actor) => {
      const studentId = ownStudentId(db, actor)
      deleteFaceTemplate(db, { studentId }, actor)
      return { studentId }
    },
  },

  /* --------------------------- notifications ---------------------------- */

  'notifications.markRead': {
    run: (db, args, actor) => {
      const notificationId = requiredId(argObject(args), 'notificationId', 'Notification')
      const row = db.notifications.find((entry) => entry.id === notificationId)
      if (!row) throw new ServiceError('Notification not found.')
      if (row.userId !== actor.id && row.userId !== `role:${actor.role}`) {
        throw new ServiceError('That notification belongs to another account.', 'forbidden')
      }
      markRead(db, notificationId)
      return { notificationId, read: true }
    },
  },

  'notifications.markAllRead': {
    run: (db, _args, actor) => {
      markAllRead(db, actor.id, actor.role)
      return { read: true }
    },
  },

  'notifications.clearRead': {
    run: (db, _args, actor) => {
      clearRead(db, actor.id, actor.role)
      return { cleared: true }
    },
  },
}

/* ------------------------------------------------------------------ */
/* Method-local input builders                                         */
/* ------------------------------------------------------------------ */

/** `AttendanceInput.ble` — null when the browser has not scanned yet. */
function bleProbe(value: unknown): {
  detected: boolean
  rssi: number | null
  deviceId: string | null
  method: 'ble-native' | 'ble-simulated'
} | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ServiceError('Bluetooth reading must be an object.')
  }
  const input = value as Args
  const method = requiredEnum(input, 'method', 'Bluetooth method', [
    'ble-native',
    'ble-simulated',
  ] as const)
  const detected = requiredBoolean(input, 'detected', 'Bluetooth detection')
  const rssi = input.rssi === undefined ? null : input.rssi
  if (rssi !== null && (typeof rssi !== 'number' || !Number.isFinite(rssi) || rssi < -200 || rssi > 20)) {
    throw new ServiceError('Signal strength must be a negative number of dBm.')
  }
  const deviceId = optionalString(input, 'deviceId', 'Device id', 80)
  return { detected, rssi, deviceId: deviceId ?? null, method }
}

/** The shared shape of a lecturer-class form (`LecturerClassInput`). */
function lecturerClassInput(args: Args) {
  const courseMode = requiredEnum(args, 'courseMode', 'Course', ['existing', 'new'] as const)
  const newCourseRaw = args.newCourse
  const input = {
    courseMode,
    courseId: optionalString(args, 'courseId', 'Course', 80) ?? '',
    newCourse: { code: '', title: '', creditHours: 0 },
    name: requiredString(args, 'name', 'Section name', 80),
    classroomId: requiredId(args, 'classroomId', 'Classroom'),
    capacity: requiredInteger(args, 'capacity', 'Capacity', 1, 2000),
    schedule: optionalSchedule(args, 'schedule', 'Timetable') ?? [],
    requiresApproval: requiredBoolean(args, 'requiresApproval', 'Requires approval'),
  }

  if (courseMode === 'new') {
    if (typeof newCourseRaw !== 'object' || newCourseRaw === null || Array.isArray(newCourseRaw)) {
      throw new ServiceError('A new course needs a code, title and credit hours.')
    }
    const newCourse = newCourseRaw as Args
    input.newCourse = {
      code: requiredString(newCourse, 'code', 'Course code', 20),
      title: requiredString(newCourse, 'title', 'Course title', 160),
      creditHours: requiredInteger(newCourse, 'creditHours', 'Credit hours', 1, 12),
    }
  }
  return input
}

/** Refuse keys a patch has no business carrying (e.g. `biometric` via settings). */
function assertKnownKeys(input: Args, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new ServiceError(`Unknown ${label} "${key}".`)
  }
}

const SETTINGS_KEYS = [
  'institutionName',
  'institutionTagline',
  'logoUploaded',
  'defaultDurationMinutes',
  'qrExpiryMinutes',
  'requiresEnrolmentApproval',
  'attendanceWindowSizeMinutes',
  'minRssi',
  'setupComplete',
] as const

const BIOMETRIC_KEYS = [
  'enabled',
  'consentVersion',
  'minSimilarity',
  'maxAttemptsPerSession',
  'livenessRequired',
  'alternativeAllowed',
  'alternativeNote',
  'retentionDays',
] as const

/** Method names, for documentation and the router's 404 message. */
export const RPC_METHOD_NAMES: string[] = Object.keys(RPC_METHODS)
