import { secureToken, uid } from '@/store/db'
import type { AttendanceSession, Database, SessionStatus } from '@/store/types'
import { logAudit, notify, ServiceError, type Actor } from './core'

export interface StartSessionInput {
  courseSectionId: string
  classroomId: string
  beaconId: string
  durationMinutes: number
}

function overlappingSession(draft: Database, sectionId: string): AttendanceSession | undefined {
  return draft.sessions.find(
    (s) =>
      s.courseSectionId === sectionId &&
      (s.status === 'active' || s.status === 'paused'),
  )
}

/**
 * Ownership check for lecturer-scoped actions.
 *
 * The signed-in actor carries the *user* id (`usr_…`) while sections and
 * sessions reference the *lecturer* profile id (`lec_…`), so we resolve
 * through the lecturer record before comparing. Admins and super admins
 * are never restricted to one lecturer's classes.
 */
function ownsSession(
  draft: Database,
  lecturerId: string,
  actor: Actor,
): boolean {
  if (actor.role !== 'lecturer') return true
  if (lecturerId === actor.id) return true
  return draft.lecturers.some((l) => l.id === lecturerId && l.userId === actor.id)
}

/**
 * Create an attendance session after validating every pre-condition.
 *
 * The backend must repeat these checks server-side — client validation is
 * convenience, never authorisation.
 */
export function startSession(
  draft: Database,
  input: StartSessionInput,
  actor: Actor,
): AttendanceSession {
  const section = draft.sections.find((s) => s.id === input.courseSectionId)
  if (!section) throw new ServiceError('Class not found.')
  if (!ownsSession(draft, section.lecturerId, actor)) {
    throw new ServiceError('You are not authorised for this class.')
  }

  const course = draft.courses.find((c) => c.id === section.courseId)
  const classroom = draft.classrooms.find((c) => c.id === input.classroomId)
  if (!classroom) throw new ServiceError('Select a valid classroom.')

  const beacon = draft.beacons.find((b) => b.id === input.beaconId)
  if (!beacon) throw new ServiceError('Select a registered beacon.')
  if (beacon.status !== 'active' && beacon.status !== 'registered') {
    throw new ServiceError(`Beacon ${beacon.deviceId} is not available (${beacon.status}).`)
  }

  if (beacon.currentClassroomId && beacon.currentClassroomId !== input.classroomId) {
    throw new ServiceError(
      `Beacon ${beacon.deviceId} is assigned to a different classroom.`,
    )
  }

  const conflict = overlappingSession(draft, section.id)
  if (conflict) {
    throw new ServiceError('This class already has an active attendance session.')
  }

  const beaconBusy = draft.sessions.find(
    (s) => s.beaconId === beacon.id && (s.status === 'active' || s.status === 'paused'),
  )
  if (beaconBusy) {
    throw new ServiceError(`Beacon ${beacon.deviceId} is already running a session.`)
  }

  const now = new Date()
  const duration = Math.max(5, Math.min(180, input.durationMinutes))
  const endsAt = new Date(now.getTime() + duration * 60_000)

  const session: AttendanceSession = {
    id: uid('ses'),
    courseSectionId: section.id,
    classroomId: classroom.id,
    beaconId: beacon.id,
    lecturerId: section.lecturerId,
    status: 'active',
    startsAt: now.toISOString(),
    endsAt: endsAt.toISOString(),
    durationMinutes: duration,
    qrToken: secureToken(24),
    qrTokenVersion: 1,
    qrExpiresAt: new Date(now.getTime() + draft.settings.qrExpiryMinutes * 60_000).toISOString(),
    createdAt: now.toISOString(),
  }

  draft.sessions.push(session)

  logAudit(draft, {
    ...actor,
    action: 'session.start',
    entity: 'attendance_session',
    entityId: session.id,
    detail: `Started ${course?.code ?? 'class'} ${section.name} in ${classroom.code} using ${beacon.deviceId}`,
  })

  notify(draft, {
    userId: section.lecturerId,
    role: 'lecturer',
    type: 'session_started',
    title: 'Attendance session started',
    body: `${course?.code ?? ''} ${section.name} — live for ${duration} minutes.`,
    href: '/lecturer/live',
  })

  return session
}

function requireSession(draft: Database, sessionId: string): AttendanceSession {
  const session = draft.sessions.find((s) => s.id === sessionId)
  if (!session) throw new ServiceError('Session not found.')
  return session
}

function assertOwner(draft: Database, session: AttendanceSession, actor: Actor): void {
  if (!ownsSession(draft, session.lecturerId, actor)) {
    throw new ServiceError('You do not control this session.')
  }
}

export function setSessionStatus(
  draft: Database,
  sessionId: string,
  status: Extract<SessionStatus, 'active' | 'paused' | 'ended'>,
  actor: Actor,
): AttendanceSession {
  const session = requireSession(draft, sessionId)
  assertOwner(draft, session, actor)

  if (session.status === 'ended') {
    throw new ServiceError('This session has already ended.')
  }

  const labels: Record<string, string> = { active: 'resumed', paused: 'paused', ended: 'ended' }
  session.status = status
  if (status === 'ended') session.endedAt = new Date().toISOString()

  logAudit(draft, {
    ...actor,
    action: `session.${labels[status]}`,
    entity: 'attendance_session',
    entityId: sessionId,
    detail: `Session ${labels[status]} for ${session.courseSectionId}`,
  })

  if (status === 'ended') {
    const section = draft.sections.find((s) => s.id === session.courseSectionId)
    const course = section ? draft.courses.find((c) => c.id === section.courseId) : undefined
    notify(draft, {
      userId: session.lecturerId,
      role: 'lecturer',
      type: 'session_ended',
      title: 'Attendance session ended',
      body: `${course?.code ?? ''} ${section?.name ?? ''} has been closed.`,
      href: '/lecturer/sessions',
    })
  }

  return session
}

/** Extend a live session by a number of minutes. */
export function extendSession(
  draft: Database,
  sessionId: string,
  extraMinutes: number,
  actor: Actor,
): AttendanceSession {
  const session = requireSession(draft, sessionId)
  assertOwner(draft, session, actor)

  if (session.status !== 'active' && session.status !== 'paused') {
    throw new ServiceError('Only a live session can be extended.')
  }

  session.endsAt = new Date(
    new Date(session.endsAt).getTime() + extraMinutes * 60_000,
  ).toISOString()
  session.durationMinutes += extraMinutes

  logAudit(draft, {
    ...actor,
    action: 'session.extend',
    entity: 'attendance_session',
    entityId: sessionId,
    detail: `Extended by ${extraMinutes} minutes`,
  })

  return session
}

/**
 * Issue a fresh QR token.
 *
 * The token is short-lived and carries no permanent classroom or device
 * secret — rotating it invalidates any previously displayed code.
 */
export function rotateQrToken(draft: Database, sessionId: string, actor: Actor): AttendanceSession {
  const session = requireSession(draft, sessionId)
  assertOwner(draft, session, actor)

  if (session.status === 'ended') throw new ServiceError('This session has ended.')

  session.qrToken = secureToken(24)
  session.qrTokenVersion += 1
  session.qrExpiresAt = new Date(
    Date.now() + draft.settings.qrExpiryMinutes * 60_000,
  ).toISOString()

  logAudit(draft, {
    ...actor,
    action: 'session.rotate_qr',
    entity: 'attendance_session',
    entityId: sessionId,
    detail: `QR token rotated to version ${session.qrTokenVersion}`,
  })

  return session
}

/** Resolve a scanned QR token to its session. */
export function resolveSessionToken(db: Database, token: string): AttendanceSession {
  const session = db.sessions.find((s) => s.qrToken === token)
  if (!session) throw new ServiceError('This QR code is not valid.')

  if (session.status === 'ended') throw new ServiceError('This attendance session has ended.')

  const expired =
    new Date(session.qrExpiresAt).getTime() < Date.now() ||
    new Date(session.endsAt).getTime() < Date.now()

  // Read-only: the status transition itself is persisted by an explicit
  // service call, never by a lookup.
  if (session.status === 'active' && expired) {
    throw new ServiceError('This QR code has expired. Ask your lecturer for a new one.')
  }
  if (session.status === 'expired' || expired) {
    throw new ServiceError('This QR code has expired. Ask your lecturer for a new one.')
  }

  return session
}
