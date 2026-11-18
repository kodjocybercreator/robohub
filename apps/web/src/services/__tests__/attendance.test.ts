import { afterEach, describe, expect, it } from 'vitest'
import { recordAttendance, runVerification } from '@/services/attendance'
import { advanceCheckIn, enrolFace } from '@/services/biometrics'
import type { Actor } from '@/services/core'
import { hardware } from '@/lib/hardware'
import { goodBle, makeDatabase, presentRecord, TEST_PIN } from '@/test/fixtures'

const studentActor: Actor = { id: 'stu_1', role: 'student', name: 'Kwesi Nkrumah' }
const UNIVERSITY_ID = 'RH/ROB/2023/001'

const base = {
  token: 'tok_test',
  universityId: UNIVERSITY_ID,
  ble: goodBle,
}

/*
 * The classroom ESP32 is not installed yet, so the face layer is gated off
 * by default. Tests that exercise the camera layer opt in explicitly and
 * this restores the real-world default after each one.
 */
afterEach(() => {
  hardware.esp32Detected = false
})

describe('runVerification — attendance gates', () => {
  it('passes every gate with a valid token, roster place, beacon and PIN', async () => {
    const db = await makeDatabase()
    const outcome = await runVerification(db, { ...base, pin: TEST_PIN })

    expect(outcome.ok).toBe(true)
    expect(outcome.sessionId).toBe('ses_1')
    expect(outcome.checks.every((c) => c.status === 'pass')).toBe(true)
  })

  it('reports the face layer as skipped while the ESP32 is offline', async () => {
    expect(hardware.esp32Detected).toBe(false)
    const db = await makeDatabase({ biometricEnabled: true })

    const outcome = await runVerification(db, { ...base, pin: TEST_PIN })
    const face = outcome.checks.find((c) => c.id === 'face')

    expect(face?.status).toBe('pass')
    expect(face?.detail).toMatch(/No ESP32 detected/i)
    expect(outcome.checks.every((c) => c.status === 'pass')).toBe(true)
    expect(outcome.ok).toBe(true)
  })

  it('refuses check-in without a PIN, even with a valid QR code', async () => {
    const db = await makeDatabase()
    const outcome = await runVerification(db, base)

    expect(outcome.ok).toBe(false)
    expect(outcome.checks.find((c) => c.id === 'credential')?.status).toBe('fail')
    expect(outcome.reason).toMatch(/PIN/)
  })

  it('refuses check-in with the wrong PIN', async () => {
    const db = await makeDatabase()
    const outcome = await runVerification(db, { ...base, pin: '0000' })

    expect(outcome.ok).toBe(false)
    expect(outcome.checks.find((c) => c.id === 'credential')?.status).toBe('fail')
  })

  it('refuses a student whose account was never activated', async () => {
    const db = await makeDatabase()
    const student = db.students[0]
    student.pinSet = false
    student.pinHash = undefined
    student.pinSalt = undefined

    const outcome = await runVerification(db, { ...base, pin: TEST_PIN })
    expect(outcome.ok).toBe(false)
    expect(outcome.checks.find((c) => c.id === 'credential')?.status).toBe('fail')
  })

  it('refuses an expired or unknown QR token', async () => {
    const db = await makeDatabase()
    const outcome = await runVerification(db, { ...base, token: 'nope', pin: TEST_PIN })

    expect(outcome.ok).toBe(false)
    expect(outcome.checks.find((c) => c.id === 'token')?.status).toBe('fail')
    expect(outcome.sessionId).toBeUndefined()
  })

  it('refuses a duplicate submission for the same session', async () => {
    const db = await makeDatabase()
    db.records.push(presentRecord('stu_1'))

    const outcome = await runVerification(db, { ...base, pin: TEST_PIN })
    expect(outcome.ok).toBe(false)
    expect(outcome.reason).toMatch(/already attended/i)
  })

  it('refuses a student who is not on the roster', async () => {
    const db = await makeDatabase()
    db.enrolments[0].status = 'pending'

    const outcome = await runVerification(db, { ...base, pin: TEST_PIN })
    expect(outcome.ok).toBe(false)
    expect(outcome.reason).toMatch(/enrolment/i)
  })

  it('refuses a beacon that is not the session beacon', async () => {
    const db = await makeDatabase()
    const outcome = await runVerification(db, {
      ...base,
      pin: TEST_PIN,
      ble: { ...goodBle, deviceId: 'RH-B999' },
    })

    expect(outcome.ok).toBe(false)
    expect(outcome.checks.find((c) => c.id === 'ble')?.status).toBe('fail')
  })
})

describe('recordAttendance — the writing function', () => {
  it('re-validates and writes a present record with the student as the audit actor', async () => {
    const db = await makeDatabase()
    const record = await recordAttendance(db, { ...base, pin: TEST_PIN }, studentActor)

    expect(record.status).toBe('present')
    expect(record.studentId).toBe('stu_1')
    expect(record.reference).toMatch(/^RH-ATT-/)
    expect(db.records).toHaveLength(1)
    expect(db.audit[0]?.actorId).toBe('stu_1')
    expect(db.audit[0]?.action).toBe('attendance.confirm')
    expect(db.checkIns[0]?.stage).toBe('confirmed')
  })

  it('writes nothing when the PIN is wrong', async () => {
    const db = await makeDatabase()
    await expect(
      recordAttendance(db, { ...base, pin: '9999' }, studentActor),
    ).rejects.toThrow()
    expect(db.records).toHaveLength(0)
  })

  it('writes nothing when the facial layer has not been cleared', async () => {
    // Hardware present, policy on: the face stage really is enforced.
    hardware.esp32Detected = true
    const db = await makeDatabase({ biometricEnabled: true })
    const descriptor = new Float32Array(128).fill(0.25)
    await enrolFace(
      db,
      { studentId: 'stu_1', descriptor, sampleCount: 6, qualityScore: 90 },
      studentActor,
    )

    await expect(
      recordAttendance(db, { ...base, pin: TEST_PIN }, studentActor),
    ).rejects.toThrow()
    expect(db.records).toHaveLength(0)
  })

  it('writes once the facial stage reaches identity', async () => {
    hardware.esp32Detected = true
    const db = await makeDatabase({ biometricEnabled: true })
    const descriptor = new Float32Array(128).fill(0.25)
    await enrolFace(
      db,
      { studentId: 'stu_1', descriptor, sampleCount: 6, qualityScore: 90 },
      studentActor,
    )
    advanceCheckIn(db, { sessionId: 'ses_1', studentId: 'stu_1', stage: 'identity' })

    const record = await recordAttendance(db, { ...base, pin: TEST_PIN }, studentActor)
    expect(record.status).toBe('present')
    expect(record.faceVerification?.verified).toBe(true)
    expect(record.faceVerification?.method).toBe('face')
  })

  it('records attendance without a faceVerification while the ESP32 is offline', async () => {
    expect(hardware.esp32Detected).toBe(false)
    // The institution *wants* the face layer, but the hardware is missing:
    // the record must be written with the face layer honestly absent, never
    // faked as verified.
    const db = await makeDatabase({ biometricEnabled: true })

    const record = await recordAttendance(db, { ...base, pin: TEST_PIN }, studentActor)

    expect(record.status).toBe('present')
    expect(record.faceVerification).toBeUndefined()
    expect(db.records).toHaveLength(1)
    expect(db.checkIns[0]?.stage).toBe('confirmed')
  })
})
