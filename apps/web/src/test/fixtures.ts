import { createSecret } from '@/store/credentials'
import type { Database } from '@/store/db'
import { defaultBiometricSettings } from '@/store/db'
import type { AttendanceRecord, AttendanceSession, Student } from '@/store/types'

/**
 * A minimal, self-contained store for service tests.
 *
 * Deliberately hand-built rather than seeded: these tests assert on
 * verification gates, so every field that a gate reads must be obvious and
 * under the test's control.
 */
export const TEST_PIN = '4821'

export interface FixtureOptions {
  /** Turn the facial layer on for gate tests (default: off). */
  biometricEnabled?: boolean
  /** Set a wrong PIN verifier so credential checks fail. */
  pin?: string
}

export async function makeDatabase(options: FixtureOptions = {}): Promise<Database> {
  const pin = await createSecret(options.pin ?? TEST_PIN)
  const now = Date.now()

  const student: Student = {
    id: 'stu_1',
    universityId: 'RH/ROB/2023/001',
    fullName: 'Kwesi Nkrumah',
    universityEmail: 'rh.rob.2023.001@robohub.edu.gh',
    programme: 'BSc Robotics Engineering',
    department: 'Robotics Engineering',
    level: 200,
    pinHash: pin.hash,
    pinSalt: pin.salt,
    pinSet: true,
    status: 'active',
    createdAt: new Date(now - 60 * 86_400_000).toISOString(),
  }

  const session: AttendanceSession = {
    id: 'ses_1',
    courseSectionId: 'sec_1',
    classroomId: 'rm_1',
    beaconId: 'bcn_1',
    lecturerId: 'lec_1',
    status: 'active',
    startsAt: new Date(now - 60_000).toISOString(),
    endsAt: new Date(now + 45 * 60_000).toISOString(),
    durationMinutes: 45,
    qrToken: 'tok_test',
    qrTokenVersion: 1,
    qrExpiresAt: new Date(now + 4 * 60_000).toISOString(),
    createdAt: new Date(now - 60_000).toISOString(),
  }

  const biometric = defaultBiometricSettings()
  biometric.enabled = options.biometricEnabled ?? false

  return {
    version: 3,
    users: [],
    students: [student],
    lecturers: [],
    academicYears: [],
    semesters: [],
    courses: [
      {
        id: 'crs_1',
        code: 'ROB 201',
        title: 'Robotics Engineering',
        leadLecturerId: 'lec_1',
        creditHours: 3,
        createdAt: new Date(now).toISOString(),
      },
    ],
    sections: [
      {
        id: 'sec_1',
        courseId: 'crs_1',
        name: 'Group A',
        lecturerId: 'lec_1',
        classroomId: 'rm_1',
        academicYearId: 'ay_1',
        semesterId: 'sem_1',
        capacity: 80,
        schedule: [{ day: 1, startTime: '09:00', endTime: '11:00' }],
        requiresApproval: false,
        isArchived: false,
        createdAt: new Date(now).toISOString(),
      },
    ],
    enrolments: [
      {
        id: 'enr_1',
        courseSectionId: 'sec_1',
        studentId: 'stu_1',
        status: 'enrolled',
        source: 'admin',
        requestedAt: new Date(now).toISOString(),
      },
    ],
    invitations: [],
    classrooms: [
      {
        id: 'rm_1',
        code: 'ENG-A101',
        name: 'Engineering Block A',
        building: 'Engineering Block',
        capacity: 120,
        createdAt: new Date(now).toISOString(),
      },
    ],
    beacons: [
      {
        id: 'bcn_1',
        deviceId: 'RH-B001',
        name: 'Beacon 1',
        hardware: 'ESP32',
        status: 'active',
        batteryLevel: 90,
        bleAdvertising: true,
        wifiConnected: true,
        lastSeenAt: new Date(now).toISOString(),
        currentClassroomId: 'rm_1',
        createdAt: new Date(now).toISOString(),
      },
    ],
    sessions: [session],
    records: [],
    notifications: [],
    audit: [],
    settings: {
      institutionName: 'Test University',
      institutionTagline: '',
      logoUploaded: false,
      academicYearId: 'ay_1',
      semesterId: 'sem_1',
      defaultDurationMinutes: 45,
      qrExpiryMinutes: 4,
      requiresEnrolmentApproval: false,
      attendanceWindowSizeMinutes: 15,
      minRssi: -85,
      setupComplete: true,
      biometric,
    },
    faceEnrolments: [],
    biometricTemplates: [],
    faceAttempts: [],
    checkIns: [],
  }
}

/** A BLE probe that satisfies the beacon layer. */
export const goodBle = {
  detected: true,
  deviceId: 'RH-B001',
  rssi: -50,
  method: 'ble-simulated' as const,
}

export function presentRecord(studentId: string): AttendanceRecord {
  return {
    id: 'rec_existing',
    session_id: 'ses_1',
    courseSectionId: 'sec_1',
    studentId,
    status: 'present',
    recordedAt: new Date().toISOString(),
    reference: 'RH-ATT-TEST-001',
    verificationMethod: 'ble-simulated',
    beaconDeviceId: 'RH-B001',
    rssi: -50,
  }
}
