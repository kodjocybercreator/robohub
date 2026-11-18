import { secureToken, uid } from '@/store/db'
import { verifySecret } from '@/store/credentials'
import type {
  AttendanceRecord,
  AttendanceSession,
  Database,
  FaceVerification,
  FaceVerificationMethod,
  Student,
} from '@/store/types'
import { isFaceScanAvailable } from '@/lib/hardware'
import { normaliseIndexNumber } from '@/data/roster'
import { advanceCheckIn } from './biometrics'
import { logAudit, notify, ServiceError, type Actor } from './core'
import { resolveSessionToken } from './sessions'

/* ------------------------------------------------------------------ */
/* Verification checklist                                              */
/* ------------------------------------------------------------------ */

export type CheckStatus = 'pass' | 'fail' | 'pending'

export interface VerificationCheck {
  id: string
  label: string
  status: CheckStatus
  detail: string
}

export interface BleProbe {
  /** Whether the phone reported seeing a classroom beacon. */
  detected: boolean
  /** Observed signal strength, dBm. Null when nothing was heard. */
  rssi: number | null
  /** Which device answered — must match the session's beacon. */
  deviceId: string | null
  /** 'ble-native' on the app build, 'ble-simulated' in the web preview. */
  method: 'ble-native' | 'ble-simulated'
}

export interface AttendanceInput {
  token: string
  universityId: string
  ble: BleProbe | null
  /**
   * The student's PIN. Verified here, never trusted as a flag — a check-in
   * without a correct PIN (or a staff confirmation in person) is refused.
   */
  pin?: string
}

export interface VerificationOutcome {
  ok: boolean
  checks: VerificationCheck[]
  /** Present only when every check passed. */
  sessionId?: string
  studentId?: string
  /** Present when a check failed — safe to show the student. */
  reason?: string
}

const PASS = (id: string, label: string, detail: string): VerificationCheck => ({
  id,
  label,
  status: 'pass',
  detail,
})

const FAIL = (id: string, label: string, detail: string): VerificationCheck => ({
  id,
  label,
  status: 'fail',
  detail,
})

const PENDING = (id: string, label: string, detail: string): VerificationCheck => ({
  id,
  label,
  status: 'pending',
  detail,
})

/**
 * Run every attendance check against the store without writing anything.
 *
 * This is the single source of truth for the checklist the student sees —
 * the UI never decides on its own whether a check passed.
 */
export async function runVerification(
  db: Database,
  input: AttendanceInput,
): Promise<VerificationOutcome> {
  const checks: VerificationCheck[] = []
  const id = normaliseIndexNumber(input.universityId)

  /* 1 — QR token */
  let session: AttendanceSession
  try {
    session = resolveSessionToken(db, input.token)
    checks.push(PASS('token', 'QR code accepted', 'The code belongs to a live attendance session.'))
  } catch (err) {
    checks.push(
      FAIL('token', 'QR code accepted', err instanceof Error ? err.message : 'Code not valid.'),
    )
    return { ok: false, checks, reason: 'This QR code cannot be used right now.' }
  }

  const section = db.sections.find((s) => s.id === session.courseSectionId)
  const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
  const classroom = db.classrooms.find((c) => c.id === session.classroomId)
  const beacon = db.beacons.find((b) => b.id === session.beaconId)

  /* 2 — session window */
  const now = Date.now()
  const withinWindow = new Date(session.endsAt).getTime() > now
  if (withinWindow) {
    checks.push(
      PASS('window', 'Session is open', `Attendance closes at ${new Date(session.endsAt).toLocaleTimeString('en-GB')}.`),
    )
  } else {
    checks.push(FAIL('window', 'Session is open', 'This session has already closed.'))
  }

  /* 3 — identity */
  const student: Student | undefined = db.students.find(
    (s) => normaliseIndexNumber(s.universityId) === id,
  )
  if (!student) {
    checks.push(
      FAIL('identity', 'Student identity', `No student record matches ${input.universityId.trim() || 'that ID'}.`),
    )
    return { ok: false, checks, reason: 'We could not find that university ID.' }
  }
  if (student.status !== 'active') {
    checks.push(
      FAIL('identity', 'Student identity', `This record is ${student.status}. Contact your administrator.`),
    )
    return { ok: false, checks, reason: 'This student record is not active.' }
  }
  checks.push(
    PASS('identity', 'Student identity', `${student.fullName} · ${student.universityId}`),
  )

  /*
   * 3b — credential proof.
   *
   * Knowing a University ID is not identity: IDs appear on class lists and
   * are easy to read off someone else's screen. Attendance therefore needs
   * the PIN that belongs to the account, verified against its PBKDF2
   * verifier. A lecturer confirming the student in person is the documented
   * alternative and satisfies the same gate.
   */
  if (!student.pinSet || !student.pinHash || !student.pinSalt) {
    checks.push(
      FAIL(
        'credential',
        'Account activated',
        'This account has no PIN yet. Activate it before marking attendance.',
      ),
    )
    return {
      ok: false,
      checks,
      reason: 'Activate your student account (set a PIN) before marking attendance.',
    }
  }

  const staffConfirmed = db.faceAttempts.some(
    (a) =>
      a.sessionId === session.id &&
      a.studentId === student.id &&
      a.outcome === 'manual_approved',
  )

  if (input.pin && (await verifySecret(input.pin.trim(), student.pinSalt, student.pinHash))) {
    checks.push(PASS('credential', 'PIN verified', 'The PIN matches this student record.'))
  } else if (staffConfirmed) {
    checks.push(
      PASS(
        'credential',
        'Identity confirmed in person',
        'A member of staff confirmed your identity for this session.',
      ),
    )
  } else if (!input.pin) {
    checks.push(
      FAIL('credential', 'PIN verified', 'Enter your PIN to prove this is your account.'),
    )
    return { ok: false, checks, reason: 'Enter your PIN to prove this is your account.' }
  } else {
    checks.push(
      FAIL('credential', 'PIN verified', 'That PIN is not correct for this University ID.'),
    )
    return { ok: false, checks, reason: 'That PIN is not correct for this University ID.' }
  }

  /* 4 — enrolment */
  const enrolment = db.enrolments.find(
    (e) => e.courseSectionId === session.courseSectionId && e.studentId === student.id,
  )
  if (!enrolment) {
    checks.push(
      FAIL(
        'enrolment',
        'Enrolment in this class',
        `You are not registered for ${course?.code ?? ''} ${section?.name ?? ''}.`,
      ),
    )
    return { ok: false, checks, reason: 'You are not registered for this class.' }
  }
  if (enrolment.status !== 'enrolled') {
    checks.push(
      FAIL(
        'enrolment',
        'Enrolment in this class',
        `Your enrolment status is ${enrolment.status}.`,
      ),
    )
    return { ok: false, checks, reason: 'Your enrolment for this class is not active.' }
  }
  checks.push(PASS('enrolment', 'Enrolment in this class', 'You are on the approved roster.'))

  /* 5 — duplicate */
  const existing = db.records.find(
    (r) => r.session_id === session.id && r.studentId === student.id && r.status === 'present',
  )
  if (existing) {
    checks.push(
      FAIL(
        'duplicate',
        'No duplicate submission',
        `Already recorded as ${existing.reference} at ${new Date(existing.recordedAt).toLocaleTimeString('en-GB')}.`,
      ),
    )
    return { ok: false, checks, reason: 'You have already attended this session.' }
  }
  checks.push(PASS('duplicate', 'No duplicate submission', 'No earlier record exists for this session.'))

  /* 6 — beacon present and advertising */
  if (!beacon) {
    checks.push(FAIL('beacon', 'Classroom beacon', 'The assigned beacon is no longer registered.'))
  } else if (!beacon.bleAdvertising) {
    checks.push(
      FAIL('beacon', 'Classroom beacon', `Beacon ${beacon.deviceId} is not advertising.`),
    )
  } else {
    checks.push(
      PASS('beacon', 'Classroom beacon', `${beacon.deviceId} is advertising in ${classroom?.code ?? 'the room'}.`),
    )
  }

  /* 7 — phone detected *that* beacon */
  if (!input.ble) {
    checks.push(
      PENDING('ble', 'Phone detected the classroom beacon', 'Bluetooth has not been scanned yet.'),
    )
  } else if (!input.ble.detected || input.ble.deviceId !== beacon?.deviceId) {
    checks.push(
      FAIL(
        'ble',
        'Phone detected the classroom beacon',
        input.ble.detected
          ? `Detected ${input.ble.deviceId ?? 'an unknown device'} — expected ${beacon?.deviceId ?? 'the session beacon'}.`
          : 'No classroom beacon was heard. Move closer and retry.',
      ),
    )
  } else {
    checks.push(
      PASS(
        'ble',
        'Phone detected the classroom beacon',
        `${input.ble.deviceId} heard at ${input.ble.rssi} dBm.`,
      ),
    )
  }

  /* 8 — proximity threshold */
  if (input.ble?.detected && input.ble.rssi !== null) {
    if (input.ble.rssi >= db.settings.minRssi) {
      checks.push(
        PASS(
          'proximity',
          'Signal strength within threshold',
          `${input.ble.rssi} dBm (limit ${db.settings.minRssi} dBm).`,
        ),
      )
    } else {
      checks.push(
        FAIL(
          'proximity',
          'Signal strength within threshold',
          `${input.ble.rssi} dBm is below the ${db.settings.minRssi} dBm limit — you may be outside the room.`,
        ),
      )
    }
  } else {
    checks.push(
      PENDING('proximity', 'Signal strength within threshold', 'Waiting for a Bluetooth reading.'),
    )
  }

  /* 9 — facial identity (third verification layer) */
  const bio = db.settings.biometric
  const faceCheckIn = db.checkIns.find(
    (r) => r.sessionId === session.id && r.studentId === student.id,
  )
  const faceEnrolled =
    db.faceEnrolments.some((f) => f.studentId === student.id && f.status === 'enrolled') &&
    db.biometricTemplates.some((t) => t.studentId === student.id && !t.revokedAt)

  /*
   * Hardware gate first: the classroom ESP32 that runs the face station is
   * not installed yet (see `lib/hardware.ts`). The face layer is therefore
   * *skipped*, not pending and not failed — the student can still confirm
   * from the QR + PIN + beacon layers. This branch is deliberately ahead of
   * every consent/enrolment branch below.
   */
  if (!isFaceScanAvailable()) {
    checks.push(
      PASS('face', 'Facial identity check', 'No ESP32 detected — facial check skipped for now.'),
    )
  } else if (!bio.enabled) {
    checks.push(
      PASS('face', 'Facial identity check', 'Face verification is switched off by the institution.'),
    )
  } else if (faceCheckIn?.stage === 'identity' || faceCheckIn?.stage === 'confirmed') {
    checks.push(
      PASS('face', 'Facial identity check', 'Your live face matched your registered identity.'),
    )
  } else if (faceCheckIn?.alternativeRequestedAt) {
    checks.push(
      PENDING(
        'face',
        'Facial identity check',
        'Your lecturer has been asked for an assisted identity check.',
      ),
    )
  } else if (faceEnrolled) {
    checks.push(
      PENDING('face', 'Facial identity check', 'The camera opens next — position your face in the frame.'),
    )
  } else if (bio.alternativeAllowed) {
    checks.push(
      PENDING(
        'face',
        'Facial identity check',
        'No face registered yet — register yours now, or ask your lecturer for an assisted check.',
      ),
    )
  } else {
    checks.push(
      FAIL('face', 'Facial identity check', 'Register your face before marking attendance.'),
    )
  }

  /* 10 — attendance window after session start */
  const openedAt = new Date(session.startsAt).getTime()
  const elapsedMinutes = (now - openedAt) / 60_000
  const allowed = db.settings.attendanceWindowSizeMinutes
  if (elapsedMinutes <= allowed) {
    checks.push(
      PASS('timeliness', 'Within the attendance window', `${Math.max(0, Math.round(allowed - elapsedMinutes))} minutes remaining in the window.`),
    )
  } else {
    checks.push(
      FAIL(
        'timeliness',
        'Within the attendance window',
        `More than ${allowed} minutes have passed since the session opened.`,
      ),
    )
  }

  /* 11 — classroom consistency */
  const classroomMatches = classroom?.id === section?.classroomId || classroom?.id === session.classroomId
  checks.push(
    classroomMatches
      ? PASS('room', 'Classroom matches the timetable', `${classroom?.code ?? '—'} · ${classroom?.name ?? ''}`)
      : FAIL('room', 'Classroom matches the timetable', 'The session room does not match the class timetable.'),
  )

  const failed = checks.find((c) => c.status === 'fail')
  if (failed) {
    return { ok: false, checks, reason: failed.detail }
  }
  if (checks.some((c) => c.status === 'pending')) {
    return {
      ok: false,
      checks,
      sessionId: session.id,
      studentId: student.id,
      reason: 'Complete the Bluetooth check before confirming.',
    }
  }

  return { ok: true, checks, sessionId: session.id, studentId: student.id }
}

/* ------------------------------------------------------------------ */
/* Recording                                                           */
/* ------------------------------------------------------------------ */

function makeReference(): string {
  const t = Date.now().toString(36).toUpperCase()
  // Random suffix from the CSPRNG — two check-ins in the same millisecond
  // must not be able to collide on a printed reference.
  return `RH-ATT-${t}-${secureToken(3).toUpperCase()}`
}

/**
 * Re-run every check against a fresh draft and, only if all pass, write the
 * record. The checks are repeated here because this is the function that
 * actually mutates state — the read-only pass above is for display.
 */
export async function recordAttendance(
  draft: Database,
  input: AttendanceInput,
  actor: Actor,
): Promise<AttendanceRecord> {
  const outcome = await runVerification(draft, input)
  if (!outcome.ok || !outcome.sessionId || !outcome.studentId) {
    const failed = outcome.checks.find((c) => c.status === 'fail')
    throw new ServiceError(outcome.reason ?? failed?.detail ?? 'Verification failed.')
  }

  const session = draft.sessions.find((s) => s.id === outcome.sessionId)!
  const student = draft.students.find((s) => s.id === outcome.studentId)!
  const beacon = draft.beacons.find((b) => b.id === session.beaconId)!
  const section = draft.sections.find((s) => s.id === session.courseSectionId)!
  const course = draft.courses.find((c) => c.id === section.courseId)

  // Server-authoritative timestamp — never taken from the client.
  const recordedAt = new Date().toISOString()

  /*
   * Third layer: the face stage must already have been passed through the
   * biometrics service for this session. runVerification checked it above;
   * this second check happens here because this is the function that writes.
   * The frontend never gets to declare "verified" on its own.
   *
   * With no ESP32 the facial layer is skipped entirely (the checklist says
   * so). We leave `faceVerification` undefined rather than inventing a
   * verified face — a record must never claim a check that never ran.
   */
  const bio = draft.settings.biometric
  let faceVerification: FaceVerification | undefined
  if (bio.enabled && isFaceScanAvailable()) {
    const checkIn = draft.checkIns.find(
      (r) => r.sessionId === session.id && r.studentId === student.id,
    )
    if (!checkIn || (checkIn.stage !== 'identity' && checkIn.stage !== 'confirmed')) {
      throw new ServiceError('Facial identity verification has not been completed.')
    }
    const attempts = draft.faceAttempts
      .filter((a) => a.sessionId === session.id && a.studentId === student.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const last = attempts[attempts.length - 1]
    const method: FaceVerificationMethod =
      last?.outcome === 'manual_approved' ? 'alternative' : 'face'
    faceVerification = {
      verified: true,
      method,
      similarity: last?.similarity ?? 0,
      threshold: last?.threshold ?? bio.minSimilarity,
      verifiedAt: last?.createdAt ?? recordedAt,
      attemptNo: last?.attemptNo ?? 1,
    }
  }

  const record: AttendanceRecord = {
    id: uid('rec'),
    session_id: session.id,
    courseSectionId: session.courseSectionId,
    studentId: student.id,
    status: 'present',
    recordedAt,
    reference: makeReference(),
    verificationMethod: input.ble?.method ?? 'ble-simulated',
    beaconDeviceId: beacon.deviceId,
    rssi: input.ble?.rssi ?? null,
    faceVerification,
  }

  draft.records.push(record)

  // Every active layer passed — close out the live stage row.
  advanceCheckIn(draft, {
    sessionId: session.id,
    studentId: student.id,
    stage: 'confirmed',
  })

  logAudit(draft, {
    actorId: actor.id,
    actorRole: actor.role,
    actorName: actor.name,
    action: 'attendance.confirm',
    entity: 'attendance_record',
    entityId: record.id,
    detail: `${student.universityId} → ${course?.code ?? ''} ${section.name} (${record.reference})`,
  })

  notify(draft, {
    userId: student.userId ?? student.id,
    role: 'student',
    type: 'attendance_confirmed',
    title: 'Attendance confirmed',
    body: `${course?.code ?? ''} ${section.name} · ${record.reference}`,
    href: '/student/history',
  })

  notify(draft, {
    userId: session.lecturerId,
    role: 'lecturer',
    type: 'attendance_confirmed',
    title: 'Student checked in',
    body: `${student.fullName} (${student.universityId}) — ${record.reference}`,
    href: '/lecturer/live',
  })

  return record
}

/* ------------------------------------------------------------------ */
/* Reporting helpers                                                   */
/* ------------------------------------------------------------------ */

export interface SessionRow {
  session: Database['sessions'][number]
  present: number
  failed: number
  enrolled: number
  rate: number
}

export function sessionRowsForSection(db: Database, sectionId: string): SessionRow[] {
  const enrolled = db.enrolments.filter(
    (e) => e.courseSectionId === sectionId && e.status === 'enrolled',
  ).length

  return db.sessions
    .filter((s) => s.courseSectionId === sectionId)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .map((session) => {
      const rows = db.records.filter((r) => r.session_id === session.id)
      const present = rows.filter((r) => r.status === 'present').length
      const failed = rows.filter((r) => r.status === 'failed').length
      return {
        session,
        present,
        failed,
        enrolled,
        rate: enrolled ? Math.round((present / enrolled) * 100) : 0,
      }
    })
}

/** Weekly attendance percentage for a section — used by the trend chart. */
export function attendanceTrend(
  db: Database,
  sectionId: string,
  weeks = 6,
): Array<{ label: string; value: number }> {
  const now = Date.now()
  const buckets: Array<{ label: string; value: number }> = []

  for (let w = weeks - 1; w >= 0; w--) {
    const end = now - w * 7 * 86_400_000
    const start = end - 7 * 86_400_000
    const sessions = db.sessions.filter((s) => {
      if (s.courseSectionId !== sectionId) return false
      const t = new Date(s.startsAt).getTime()
      return t >= start && t < end
    })

    const enrolled = db.enrolments.filter(
      (e) => e.courseSectionId === sectionId && e.status === 'enrolled',
    ).length

    if (sessions.length === 0 || enrolled === 0) {
      buckets.push({ label: `W${weeks - w}`, value: 0 })
      continue
    }

    const present = db.records.filter(
      (r) => sessions.some((s) => s.id === r.session_id) && r.status === 'present',
    ).length

    buckets.push({
      label: `W${weeks - w}`,
      value: Math.round((present / (enrolled * sessions.length)) * 100),
    })
  }

  return buckets
}
