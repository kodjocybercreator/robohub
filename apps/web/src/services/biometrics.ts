/**
 * Facial verification service — the layer that DECIDES.
 *
 * This module plays the part the Express API will play in production. The
 * UI never decides that a face matched: it captures samples, hands the
 * descriptor here, and renders whatever this service returns. Every
 * threshold, rate limit, consent and retention rule is enforced here so the
 * rules survive a UI change.
 *
 * Three independent attendance layers — QR, ESP32 BLE beacon, face — must
 * all pass before `recordAttendance` writes anything (see
 * services/attendance.ts).
 *
 * Honest status: comparisons run locally against an obfuscated template
 * while the backend is deferred. The backend must re-validate every result
 * server-side, store templates in a KMS-encrypted dedicated store, and
 * never trust a client-declared "verified" flag. See docs/BIOMETRICS.md.
 */

import { decodeTemplate, encodeTemplate } from '@/lib/biometricCrypto'
import { uid } from '@/store/db'
import type {
  BiometricSettings,
  BiometricTemplate,
  CheckIn,
  CheckInStage,
  Database,
  FaceAttempt,
  FaceAttemptOutcome,
  FaceEnrolment,
} from '@/store/types'
import { logAudit, notify, ServiceError, type Actor } from './core'

/* ------------------------------------------------------------------ */
/* Shared copy                                                         */
/* ------------------------------------------------------------------ */

/** Shown verbatim in the REGISTER YOUR FACE consent notice. */
export const FACE_ENROLMENT_EXPLANATION =
  'To protect your student account and prevent attendance impersonation, we require a one-time facial registration. Your facial information will be securely stored and used to verify your identity whenever you mark attendance.'

/** Purpose clause recorded with every consent decision. */
export const FACE_CONSENT_PURPOSE =
  'Verifying your identity when you mark attendance for a class. Your facial template is used only for attendance verification — never for advertising, tracking or any unrelated purpose.'

/** Model family the descriptors come from — recorded with each template. */
export const FACE_MODEL_VERSION = 'tiny_face_detector+face_landmark_68+face_recognition'

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export interface FaceDecision {
  ok: boolean
  outcome: FaceAttemptOutcome
  /** 0–100 similarity measured against the enrolled template. */
  similarity: number
  /** Threshold in force when the decision was made. */
  threshold: number
  /** 1-based attempt number this decision consumed. */
  attemptNo: number
  /** Attempts still available in this session after this decision. */
  remaining: number
  /** Student-safe explanation. */
  reason: string
  /** Check-in stage after the decision. */
  stage: CheckInStage
}

export interface BiometricStats {
  totalStudents: number
  enrolled: number
  awaiting: number
  declined: number
  revoked: number
  templates: number
  attempts: {
    total: number
    passed: number
    failed: number
    rateLimited: number
    manual: number
    failuresLast7Days: number
  }
  pendingAlternatives: number
  oldestAttemptAt: string | null
}

/* ------------------------------------------------------------------ */
/* Selectors (read-only)                                               */
/* ------------------------------------------------------------------ */

export function biometricSettings(db: Database): BiometricSettings {
  return db.settings.biometric
}

export function faceEnrolmentFor(db: Database, studentId: string): FaceEnrolment | null {
  return db.faceEnrolments.find((f) => f.studentId === studentId) ?? null
}

/** True only when an active (non-revoked) template exists for the student. */
export function isFaceEnrolled(db: Database, studentId: string): boolean {
  const enrolment = faceEnrolmentFor(db, studentId)
  if (!enrolment || enrolment.status !== 'enrolled' || !enrolment.templateId) return false
  return db.biometricTemplates.some(
    (t) => t.id === enrolment.templateId && t.studentId === studentId && !t.revokedAt,
  )
}

export function checkInFor(
  db: Database,
  sessionId: string,
  studentId: string,
): CheckIn | null {
  return (
    db.checkIns.find((r) => r.sessionId === sessionId && r.studentId === studentId) ?? null
  )
}

export function faceAttemptsFor(
  db: Database,
  sessionId: string,
  studentId: string,
): FaceAttempt[] {
  return db.faceAttempts
    .filter((a) => a.sessionId === sessionId && a.studentId === studentId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** Failed attempts spent in this session — the rate-limit budget. */
export function spentAttempts(db: Database, sessionId: string, studentId: string): number {
  return faceAttemptsFor(db, sessionId, studentId).filter(
    (a) => a.outcome === 'fail' || a.outcome === 'rate_limited',
  ).length
}

export function remainingAttempts(
  db: Database,
  sessionId: string,
  studentId: string,
): number {
  const spent = spentAttempts(db, sessionId, studentId)
  return Math.max(0, db.settings.biometric.maxAttemptsPerSession - spent)
}

/** Aggregate numbers for the administrator's biometrics dashboard. */
export function biometricStats(db: Database): BiometricStats {
  const now = Date.now()
  const week = now - 7 * 86_400_000

  const attempts = db.faceAttempts
  const status = (s: FaceEnrolment['status']) =>
    db.faceEnrolments.filter((f) => f.status === s).length

  return {
    totalStudents: db.students.filter((s) => s.status === 'active').length,
    enrolled: status('enrolled'),
    awaiting: db.students.filter(
      (s) => s.status === 'active' && !db.faceEnrolments.some((f) => f.studentId === s.id),
    ).length,
    declined: db.faceEnrolments.filter(
      (f) => f.status === 'not_enrolled' && Boolean(f.consent.declinedAt),
    ).length,
    revoked: status('revoked'),
    templates: db.biometricTemplates.filter((t) => !t.revokedAt).length,
    attempts: {
      total: attempts.length,
      passed: attempts.filter((a) => a.outcome === 'pass').length,
      failed: attempts.filter((a) => a.outcome === 'fail').length,
      rateLimited: attempts.filter((a) => a.outcome === 'rate_limited').length,
      manual: attempts.filter((a) => a.outcome === 'manual_approved').length,
      failuresLast7Days: attempts.filter(
        (a) => a.outcome === 'fail' && new Date(a.createdAt).getTime() >= week,
      ).length,
    },
    pendingAlternatives: db.checkIns.filter((r) => r.alternativeRequestedAt).length,
    oldestAttemptAt:
      attempts.length > 0
        ? attempts.map((a) => a.createdAt).sort((a, b) => a.localeCompare(b))[0]
        : null,
  }
}

/* ------------------------------------------------------------------ */
/* Stage machine — drives the lecturer's live table                    */
/* ------------------------------------------------------------------ */

const STAGE_ORDER: Record<Exclude<CheckInStage, 'failed'>, number> = {
  waiting: 0,
  qr: 1,
  beacon: 2,
  face_pending: 3,
  identity: 4,
  confirmed: 5,
}

/**
 * Advance (never rewind) a student's check-in stage for one session.
 *
 * `failed` can be set from anywhere and can be recovered from — a student
 * who retries after a failure moves forward again. Returns the stored row.
 */
export function advanceCheckIn(
  draft: Database,
  input: { sessionId: string; studentId: string; stage: CheckInStage; reason?: string },
): CheckIn {
  const now = new Date().toISOString()
  let row = draft.checkIns.find(
    (r) => r.sessionId === input.sessionId && r.studentId === input.studentId,
  )
  if (!row) {
    row = {
      id: uid('chk'),
      sessionId: input.sessionId,
      studentId: input.studentId,
      stage: 'waiting',
      attemptCount: 0,
      updatedAt: now,
    }
    draft.checkIns.push(row)
  }

  const current = row.stage
  const order = (s: CheckInStage) => (s === 'failed' ? -1 : STAGE_ORDER[s])
  const apply =
    input.stage === 'failed' || current === 'failed' || order(input.stage) >= order(current)

  if (apply) {
    row.stage = input.stage
    if (input.stage === 'qr') {
      row.qrVerifiedAt = now
      row.failedAt = undefined
      row.failureReason = undefined
    }
    if (input.stage === 'beacon') row.beaconVerifiedAt = now
    if (input.stage === 'face_pending') row.faceVerifiedAt = undefined
    if (input.stage === 'identity') {
      row.faceVerifiedAt = now
      row.failedAt = undefined
      row.failureReason = undefined
    }
    if (input.stage === 'confirmed') row.confirmedAt = now
    if (input.stage === 'failed') {
      row.failedAt = now
      row.failureReason = input.reason
    }
    row.updatedAt = now
  }
  return row
}

/* ------------------------------------------------------------------ */
/* Similarity                                                          */
/* ------------------------------------------------------------------ */

/**
 * Euclidean distance between two 128-D descriptors mapped to 0–100.
 *
 * 100 = identical vectors, 0 = distance of 1.0 or more. Typical face-api
 * distances are ~0.3–0.5 for the same person and >0.6 for different people,
 * so the default threshold of 50 sits between the two clusters. The
 * administrator can tighten or loosen it from the biometrics settings.
 */
export function similarityScore(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i]
    sum += d * d
  }
  const distance = Math.sqrt(sum)
  return Math.max(0, Math.min(100, Math.round((1 - distance) * 100)))
}

/* ------------------------------------------------------------------ */
/* Enrolment                                                           */
/* ------------------------------------------------------------------ */

function requireStudent(draft: Database, studentId: string) {
  const student = draft.students.find((s) => s.id === studentId)
  if (!student) throw new ServiceError('Student record not found.')
  if (student.status !== 'active') throw new ServiceError('This student record is not active.')
  return student
}

/**
 * Create or replace the student's facial identity.
 *
 * One verified account holds exactly one enrolled face; re-running this
 * replaces the previous template through the same consented, audited path
 * (the documented process for updating facial information).
 */
export async function enrolFace(
  draft: Database,
  input: {
    studentId: string
    descriptor: Float32Array
    sampleCount: number
    qualityScore: number
  },
  actor: Actor,
): Promise<FaceEnrolment> {
  const settings = draft.settings.biometric
  if (!settings.enabled) {
    throw new ServiceError('Facial verification is switched off by the institution.')
  }
  const student = requireStudent(draft, input.studentId)

  const now = new Date().toISOString()
  const encoded = await encodeTemplate(student.id, input.descriptor)

  let enrolment = faceEnrolmentFor(draft, student.id)
  const replacing = Boolean(enrolment?.templateId)

  let template: BiometricTemplate | undefined
  if (enrolment?.templateId) {
    template = draft.biometricTemplates.find(
      (t) => t.id === enrolment!.templateId && t.studentId === student.id,
    )
  }

  if (template) {
    template.payload = encoded.payload
    template.scheme = encoded.scheme
    template.modelVersion = FACE_MODEL_VERSION
    template.updatedAt = now
    template.revokedAt = undefined
  } else {
    template = {
      id: uid('btx'),
      studentId: student.id,
      faceEnrolmentId: enrolment?.id ?? uid('fen'),
      payload: encoded.payload,
      scheme: encoded.scheme,
      modelVersion: FACE_MODEL_VERSION,
      createdAt: now,
      updatedAt: now,
    }
    draft.biometricTemplates.push(template)
  }

  if (!enrolment) {
    enrolment = {
      id: uid('fen'),
      studentId: student.id,
      status: 'not_enrolled',
      consent: {
        granted: false,
        version: settings.consentVersion,
        purpose: FACE_CONSENT_PURPOSE,
      },
      sampleCount: 0,
      qualityScore: 0,
    }
    draft.faceEnrolments.push(enrolment)
  }

  enrolment.status = 'enrolled'
  enrolment.consent = {
    granted: true,
    version: settings.consentVersion,
    grantedAt: now,
    purpose: FACE_CONSENT_PURPOSE,
  }
  enrolment.enrolledAt ??= now
  enrolment.updatedAt = now
  enrolment.sampleCount = input.sampleCount
  enrolment.qualityScore = input.qualityScore
  enrolment.templateId = template.id

  logAudit(draft, {
    ...actor,
    action: replacing ? 'face.enrol.update' : 'face.enrol',
    entity: 'face_enrolment',
    entityId: enrolment.id,
    detail: `${student.universityId} — ${input.sampleCount} samples, consent v${settings.consentVersion}`,
  })

  notify(draft, {
    userId: student.userId ?? student.id,
    role: 'student',
    type: 'system',
    title: replacing ? 'Face registration updated' : 'Face registration complete',
    body: 'Your facial identity is registered and will be used to verify you at attendance.',
    href: '/student/face',
  })

  return enrolment
}

/** Record a refusal — the student takes the non-biometric alternative. */
export function declineFaceEnrolment(
  draft: Database,
  input: { studentId: string },
  actor: Actor,
): FaceEnrolment {
  const student = requireStudent(draft, input.studentId)
  const settings = draft.settings.biometric
  const now = new Date().toISOString()

  let enrolment = faceEnrolmentFor(draft, student.id)
  if (!enrolment) {
    enrolment = {
      id: uid('fen'),
      studentId: student.id,
      status: 'not_enrolled',
      consent: { granted: false, version: settings.consentVersion, purpose: FACE_CONSENT_PURPOSE },
      sampleCount: 0,
      qualityScore: 0,
    }
    draft.faceEnrolments.push(enrolment)
  }

  enrolment.status = 'not_enrolled'
  enrolment.consent = {
    granted: false,
    version: settings.consentVersion,
    purpose: FACE_CONSENT_PURPOSE,
    declinedAt: now,
  }
  enrolment.updatedAt = now

  logAudit(draft, {
    ...actor,
    action: 'face.consent.decline',
    entity: 'face_enrolment',
    entityId: enrolment.id,
    detail: `${student.universityId} declined facial enrolment (consent v${settings.consentVersion})`,
  })

  return enrolment
}

/**
 * Student-requested deletion: the template row is removed outright and the
 * enrolment is revoked — the documented secure-deletion path.
 */
export function deleteFaceTemplate(
  draft: Database,
  input: { studentId: string },
  actor: Actor,
): void {
  const student = requireStudent(draft, input.studentId)
  const enrolment = faceEnrolmentFor(draft, student.id)
  if (!enrolment) throw new ServiceError('No facial enrolment to delete.')

  const before = draft.biometricTemplates.length
  draft.biometricTemplates = draft.biometricTemplates.filter(
    (t) => t.studentId !== student.id,
  )
  const removed = before - draft.biometricTemplates.length

  const now = new Date().toISOString()
  enrolment.status = 'revoked'
  enrolment.templateId = undefined
  enrolment.updatedAt = now
  enrolment.consent = {
    granted: false,
    version: enrolment.consent.version,
    purpose: FACE_CONSENT_PURPOSE,
    declinedAt: now,
  }

  logAudit(draft, {
    ...actor,
    action: 'face.template.delete',
    entity: 'face_enrolment',
    entityId: enrolment.id,
    detail: `${student.universityId} — ${removed} template(s) securely removed at the student's request`,
  })
}

/* ------------------------------------------------------------------ */
/* Verification                                                        */
/* ------------------------------------------------------------------ */

/**
 * Compare a live descriptor against the enrolled template and record the
 * decision. Rate limits, the similarity threshold and the liveness rule are
 * applied here — the caller only supplies evidence.
 */
export async function verifyFace(
  draft: Database,
  input: {
    sessionId: string
    studentId: string
    descriptor: Float32Array
    liveness: 'pass' | 'fail' | 'unknown'
    actor: Actor
  },
): Promise<FaceDecision> {
  const settings = draft.settings.biometric
  if (!settings.enabled) {
    throw new ServiceError('Facial verification is switched off by the institution.')
  }

  const session = draft.sessions.find((s) => s.id === input.sessionId)
  if (!session) throw new ServiceError('Session not found.')
  if (session.status !== 'active' && session.status !== 'paused') {
    throw new ServiceError('This attendance session is no longer open.')
  }

  const student = requireStudent(draft, input.studentId)
  const enrolment = faceEnrolmentFor(draft, student.id)
  const template = enrolment?.templateId
    ? draft.biometricTemplates.find(
        (t) => t.id === enrolment.templateId && t.studentId === student.id && !t.revokedAt,
      )
    : undefined
  if (!enrolment || enrolment.status !== 'enrolled' || !template) {
    throw new ServiceError('No face is registered for this account yet.')
  }

  // Make sure a stage row exists before attempts are written against it.
  advanceCheckIn(draft, {
    sessionId: session.id,
    studentId: student.id,
    stage: 'face_pending',
  })

  const threshold = settings.minSimilarity
  const prior = faceAttemptsFor(draft, session.id, student.id)
  const spent = prior.filter((a) => a.outcome === 'fail' || a.outcome === 'rate_limited').length
  const attemptNo = spent + 1
  const now = new Date().toISOString()

  const record = (
    outcome: FaceAttemptOutcome,
    similarity: number,
    liveness: FaceAttempt['liveness'],
    reason: string,
  ): FaceAttempt => {
    const attempt: FaceAttempt = {
      id: uid('fat'),
      sessionId: session.id,
      studentId: student.id,
      outcome,
      similarity,
      threshold,
      liveness,
      reason,
      attemptNo,
      decidedBy: outcome === 'manual_approved' ? input.actor.id : 'service',
      createdAt: now,
    }
    draft.faceAttempts.push(attempt)
    const checkIn = draft.checkIns.find(
      (r) => r.sessionId === session.id && r.studentId === student.id,
    )
    if (checkIn) checkIn.attemptCount += 1
    return attempt
  }

  /* Rate limit — lock out after the configured number of failures. */
  if (spent >= settings.maxAttemptsPerSession) {
    const attempt = record('rate_limited', 0, input.liveness, 'Too many failed attempts in this session.')
    logAudit(draft, {
      ...input.actor,
      action: 'face.verify.rate_limited',
      entity: 'face_attempt',
      entityId: attempt.id,
      detail: `${student.universityId} is locked out of face verification for this session`,
    })
    advanceCheckIn(draft, {
      sessionId: session.id,
      studentId: student.id,
      stage: 'failed',
      reason: 'Too many failed face attempts — ask your lecturer for an assisted check.',
    })
    return {
      ok: false,
      outcome: 'rate_limited',
      similarity: 0,
      threshold,
      attemptNo,
      remaining: 0,
      reason: 'Too many failed attempts in this session. Ask your lecturer for an assisted identity check.',
      stage: 'failed',
    }
  }

  /* Decrypt the stored template — a hard failure is a re-registration. */
  const stored = await decodeTemplate(student.id, template.payload, template.scheme as 'aes-gcm' | 'xor-v1')
  if (!stored) {
    throw new ServiceError('Your stored face data could not be read. Please register your face again.')
  }

  const similarity = similarityScore(input.descriptor, stored)
  const livenessOk = !settings.livenessRequired || input.liveness === 'pass'
  const matched = similarity >= threshold
  const ok = matched && livenessOk

  const reason = !livenessOk
    ? 'Liveness check failed — blink naturally while the samples are captured.'
    : !matched
      ? 'Your live face did not match your registered identity closely enough.'
      : 'Live face matched your registered identity.'

  const attempt = record(ok ? 'pass' : 'fail', similarity, input.liveness, reason)

  logAudit(draft, {
    ...input.actor,
    action: ok ? 'face.verify.pass' : 'face.verify.fail',
    entity: 'face_attempt',
    entityId: attempt.id,
    detail: `${student.universityId} — ${ok ? 'matched' : 'did not match'} (threshold ${threshold}%, attempt ${attemptNo})`,
  })

  const stage: CheckInStage = ok ? 'identity' : 'failed'
  advanceCheckIn(draft, {
    sessionId: session.id,
    studentId: student.id,
    stage,
    reason: ok ? undefined : reason,
  })

  return {
    ok,
    outcome: ok ? 'pass' : 'fail',
    similarity,
    threshold,
    attemptNo,
    remaining: Math.max(0, settings.maxAttemptsPerSession - (spent + 1)),
    reason,
    stage,
  }
}

/* ------------------------------------------------------------------ */
/* Alternative (non-biometric) verification                            */
/* ------------------------------------------------------------------ */

/** Student asks for a staff-assisted identity check instead of a face scan. */
export function requestAlternativeVerification(
  draft: Database,
  input: { sessionId: string; studentId: string },
  actor: Actor,
): CheckIn {
  const settings = draft.settings.biometric
  if (!settings.alternativeAllowed) {
    throw new ServiceError('No alternative verification is configured. Contact your administrator.')
  }
  const session = draft.sessions.find((s) => s.id === input.sessionId)
  if (!session) throw new ServiceError('Session not found.')
  const student = requireStudent(draft, input.studentId)

  const row = advanceCheckIn(draft, {
    sessionId: input.sessionId,
    studentId: input.studentId,
    stage: 'face_pending',
  })
  row.alternativeRequestedAt = new Date().toISOString()
  row.updatedAt = new Date().toISOString()

  logAudit(draft, {
    ...actor,
    action: 'face.alternative.request',
    entity: 'check_in',
    entityId: row.id,
    detail: `${student.universityId} requested an assisted identity check for this session`,
  })

  notify(draft, {
    userId: session.lecturerId,
    role: 'lecturer',
    type: 'system',
    title: 'Assisted verification requested',
    body: `${student.fullName} (${student.universityId}) asked for a staff-assisted identity check.`,
    href: '/lecturer/live',
  })

  return row
}

/**
 * Lecturer (or administrator) confirms the student's identity in person and
 * releases the face requirement for this session only.
 */
export function approveAlternativeVerification(
  draft: Database,
  input: { sessionId: string; studentId: string },
  actor: Actor,
): void {
  const settings = draft.settings.biometric
  if (!settings.alternativeAllowed) {
    throw new ServiceError('Alternative verification is disabled in settings.')
  }
  if (actor.role === 'student') {
    throw new ServiceError('Only a lecturer or administrator can approve an assisted check.')
  }
  const session = draft.sessions.find((s) => s.id === input.sessionId)
  if (!session) throw new ServiceError('Session not found.')
  const student = requireStudent(draft, input.studentId)

  const row = advanceCheckIn(draft, {
    sessionId: input.sessionId,
    studentId: input.studentId,
    stage: 'identity',
  })
  row.alternativeRequestedAt = undefined
  row.updatedAt = new Date().toISOString()

  const attemptNo = faceAttemptsFor(draft, input.sessionId, input.studentId).length + 1
  const attempt: FaceAttempt = {
    id: uid('fat'),
    sessionId: input.sessionId,
    studentId: student.id,
    outcome: 'manual_approved',
    similarity: 0,
    threshold: settings.minSimilarity,
    liveness: 'unknown',
    reason: 'Assisted identity check approved by staff.',
    attemptNo,
    decidedBy: actor.id,
    createdAt: new Date().toISOString(),
  }
  draft.faceAttempts.push(attempt)

  logAudit(draft, {
    ...actor,
    action: 'face.alternative.approve',
    entity: 'face_attempt',
    entityId: attempt.id,
    detail: `${student.universityId} confirmed in person for this session`,
  })

  notify(draft, {
    userId: student.userId ?? student.id,
    role: 'student',
    type: 'system',
    title: 'Identity confirmed by your lecturer',
    body: 'Continue to confirmation to record your attendance.',
    href: '/student',
  })
}

/* ------------------------------------------------------------------ */
/* Settings & retention                                                */
/* ------------------------------------------------------------------ */

export function setBiometricSettings(
  draft: Database,
  patch: Partial<BiometricSettings>,
  actor: Actor,
): BiometricSettings {
  const next: BiometricSettings = { ...draft.settings.biometric, ...patch }
  next.minSimilarity = Math.max(0, Math.min(100, Math.round(next.minSimilarity)))
  next.maxAttemptsPerSession = Math.max(1, Math.min(10, Math.round(next.maxAttemptsPerSession)))
  next.retentionDays = Math.max(7, Math.min(3650, Math.round(next.retentionDays)))
  draft.settings.biometric = next

  logAudit(draft, {
    ...actor,
    action: 'settings.biometric',
    entity: 'system_settings',
    entityId: 'biometric',
    detail: `Face verification updated — ${next.enabled ? 'on' : 'off'}, threshold ${next.minSimilarity}%, ${next.maxAttemptsPerSession} attempts/session, retention ${next.retentionDays} days`,
  })
  return next
}

/**
 * Retention policy in action: drop attempt audit rows older than the
 * configured number of days. Templates are kept until the student
 * withdraws consent or the account is removed.
 */
export function purgeExpiredAttempts(draft: Database, actor: Actor): number {
  const days = draft.settings.biometric.retentionDays
  const cutoff = Date.now() - days * 86_400_000
  const before = draft.faceAttempts.length
  draft.faceAttempts = draft.faceAttempts.filter(
    (a) => new Date(a.createdAt).getTime() >= cutoff,
  )
  const removed = before - draft.faceAttempts.length

  if (removed > 0) {
    logAudit(draft, {
      ...actor,
      action: 'face.retention.purge',
      entity: 'face_attempt',
      entityId: 'retention',
      detail: `Removed ${removed} verification attempt record(s) older than ${days} days`,
    })
  }
  return removed
}
