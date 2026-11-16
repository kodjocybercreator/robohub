import { describe, expect, it } from 'vitest'
import {
  approveAlternativeVerification,
  deleteFaceTemplate,
  enrolFace,
  isFaceEnrolled,
  purgeExpiredAttempts,
  remainingAttempts,
  requestAlternativeVerification,
  similarityScore,
  verifyFace,
  type FaceDecision,
} from '@/services/biometrics'
import type { Actor } from '@/services/core'
import { makeDatabase } from '@/test/fixtures'

const studentActor: Actor = { id: 'stu_1', role: 'student', name: 'Kwesi Nkrumah' }
const lecturerActor: Actor = { id: 'lec_1', role: 'lecturer', name: 'Dr Kwame Asante' }

const descriptor = new Float32Array(128).fill(0.25)
const differentFace = new Float32Array(128).fill(-0.75)

async function enrolledDb() {
  const db = await makeDatabase({ biometricEnabled: true })
  await enrolFace(
    db,
    { studentId: 'stu_1', descriptor, sampleCount: 6, qualityScore: 90 },
    studentActor,
  )
  return db
}

function verify(db: Awaited<ReturnType<typeof makeDatabase>>, face: Float32Array) {
  return verifyFace(db, {
    sessionId: 'ses_1',
    studentId: 'stu_1',
    descriptor: face,
    liveness: 'pass',
    actor: studentActor,
  })
}

describe('template protection', () => {
  it('round-trips a descriptor through encode/decode unchanged', async () => {
    const { encodeTemplate, decodeTemplate } = await import('@/lib/biometricCrypto')
    const encoded = await encodeTemplate('stu_1', descriptor)
    const decoded = await decodeTemplate('stu_1', encoded.payload, encoded.scheme)

    expect(decoded).not.toBeNull()
    expect(Array.from(decoded ?? [])).toEqual(Array.from(descriptor))
  })

  it('refuses to decode a template with the wrong owner', async () => {
    const { encodeTemplate, decodeTemplate } = await import('@/lib/biometricCrypto')
    const encoded = await encodeTemplate('stu_1', descriptor)
    const decoded = await decodeTemplate('stu_999', encoded.payload, encoded.scheme)

    expect(decoded).toBeNull()
  })
})

describe('similarity scoring', () => {
  it('scores an identical descriptor at 100 and a distant one at 0', () => {
    expect(similarityScore(descriptor, descriptor)).toBe(100)
    expect(similarityScore(descriptor, differentFace)).toBe(0)
  })
})

describe('face enrolment', () => {
  it('stores a protected template and marks the student enrolled', async () => {
    const db = await enrolledDb()

    expect(isFaceEnrolled(db, 'stu_1')).toBe(true)
    expect(db.biometricTemplates).toHaveLength(1)
    // The stored payload must not be the raw descriptor.
    expect(db.biometricTemplates[0]?.payload).not.toContain('0.25')
    expect(db.faceEnrolments[0]?.consent.granted).toBe(true)
  })

  it('records a consent refusal without creating a template', async () => {
    const db = await makeDatabase({ biometricEnabled: true })
    const { declineFaceEnrolment } = await import('@/services/biometrics')
    declineFaceEnrolment(db, { studentId: 'stu_1' }, studentActor)

    expect(isFaceEnrolled(db, 'stu_1')).toBe(false)
    expect(db.biometricTemplates).toHaveLength(0)
    expect(db.faceEnrolments[0]?.consent.declinedAt).toBeTruthy()
  })

  it('deletes the template outright when the student withdraws', async () => {
    const db = await enrolledDb()
    deleteFaceTemplate(db, { studentId: 'stu_1' }, studentActor)

    expect(db.biometricTemplates).toHaveLength(0)
    expect(isFaceEnrolled(db, 'stu_1')).toBe(false)
    expect(db.audit[0]?.action).toBe('face.template.delete')
  })
})

describe('face verification decisions', () => {
  it('passes the enrolled face and advances the check-in stage', async () => {
    const db = await enrolledDb()
    const decision = await verify(db, descriptor)

    expect(decision.ok).toBe(true)
    expect(decision.similarity).toBe(100)
    expect(decision.stage).toBe('identity')
    expect(db.checkIns[0]?.stage).toBe('identity')
  })

  it('fails a different face below the threshold', async () => {
    const db = await enrolledDb()
    const decision = await verify(db, differentFace)

    expect(decision.ok).toBe(false)
    expect(decision.similarity).toBeLessThan(decision.threshold)
    expect(decision.stage).toBe('failed')
  })

  it('refuses a pass when liveness is required and missing', async () => {
    const db = await enrolledDb()
    const decision = await verifyFace(db, {
      sessionId: 'ses_1',
      studentId: 'stu_1',
      descriptor,
      liveness: 'fail',
      actor: studentActor,
    })

    expect(decision.ok).toBe(false)
    expect(decision.reason).toMatch(/liveness/i)
  })

  it('locks out after the configured number of failures', async () => {
    const db = await enrolledDb()
    const max = db.settings.biometric.maxAttemptsPerSession

    const attempts: FaceDecision[] = []
    for (let i = 0; i < max; i++) attempts.push(await verify(db, differentFace))
    expect(attempts.every((a) => a.outcome === 'fail')).toBe(true)
    expect(remainingAttempts(db, 'ses_1', 'stu_1')).toBe(0)

    const locked = await verify(db, descriptor)
    // Even the correct face is refused once the budget is spent.
    expect(locked.ok).toBe(false)
    expect(locked.outcome).toBe('rate_limited')
  })

  it('does not let a student approve their own assisted check', async () => {
    const db = await enrolledDb()
    requestAlternativeVerification(db, { sessionId: 'ses_1', studentId: 'stu_1' }, studentActor)

    expect(() =>
      approveAlternativeVerification(
        db,
        { sessionId: 'ses_1', studentId: 'stu_1' },
        studentActor,
      ),
    ).toThrow(/lecturer or administrator/i)
  })

  it('advances the stage when a lecturer approves in person', async () => {
    const db = await enrolledDb()
    requestAlternativeVerification(db, { sessionId: 'ses_1', studentId: 'stu_1' }, studentActor)
    approveAlternativeVerification(
      db,
      { sessionId: 'ses_1', studentId: 'stu_1' },
      lecturerActor,
    )

    expect(db.checkIns[0]?.stage).toBe('identity')
    expect(db.faceAttempts.at(-1)?.outcome).toBe('manual_approved')
  })
})

describe('retention', () => {
  it('purges attempt audit rows older than the policy and audits the purge', async () => {
    const db = await enrolledDb()
    const days = db.settings.biometric.retentionDays
    const stale = new Date(Date.now() - (days + 10) * 86_400_000).toISOString()

    db.faceAttempts.push(
      {
        id: 'fat_old',
        sessionId: 'ses_1',
        studentId: 'stu_1',
        outcome: 'fail',
        similarity: 20,
        threshold: 50,
        liveness: 'pass',
        reason: 'stale',
        attemptNo: 1,
        decidedBy: 'service',
        createdAt: stale,
      },
      {
        id: 'fat_new',
        sessionId: 'ses_1',
        studentId: 'stu_1',
        outcome: 'pass',
        similarity: 90,
        threshold: 50,
        liveness: 'pass',
        reason: 'fresh',
        attemptNo: 2,
        decidedBy: 'service',
        createdAt: new Date().toISOString(),
      },
    )

    const removed = purgeExpiredAttempts(db, lecturerActor)

    expect(removed).toBe(1)
    expect(db.faceAttempts).toHaveLength(1)
    expect(db.faceAttempts[0]?.id).toBe('fat_new')
    expect(db.audit[0]?.action).toBe('face.retention.purge')
  })
})
