import {
  defaultBiometricSettings,
  secureToken,
  STORAGE_VERSION,
  uid,
  type Database,
} from './db'
import { createSecret } from './credentials'
import { images } from '@/data/images'
import { FACE_CONSENT_PURPOSE } from '@/services/biometrics'
import { encodeTemplate } from '@/lib/biometricCrypto'
import type {
  AttendanceRecord,
  AttendanceSession,
  ClassEnrolment,
  CourseSection,
  EnrolmentInvitation,
  Lecturer,
  Student,
} from './types'

/**
 * Sample data used while the backend is deferred.
 *
 * - The institution is intentionally BLANK: the administrator enters it on
 *   first run (first-run setup wizard). Nothing invents a real university.
 * - Courses and people are clearly fictional academic examples.
 * - A "DEMO MODE" badge is shown across the app so sample data is never
 *   mistaken for live production records.
 */

const DAY = 86_400_000

function iso(d: Date): string {
  return d.toISOString()
}

function daysAgo(n: number): Date {
  return new Date(Date.now() - n * DAY)
}

function daysAhead(n: number): Date {
  return new Date(Date.now() + n * DAY)
}

function at(base: Date, hours: number, minutes = 0): Date {
  const d = new Date(base)
  d.setHours(hours, minutes, 0, 0)
  return d
}

const LECTURERS = [
  { staffId: 'RH-L001', fullName: 'Dr Kwame Asante', email: 'k.asante@robohub.edu.gh', department: 'Robotics Engineering' },
  { staffId: 'RH-L002', fullName: 'Dr Ama Owusu', email: 'a.owusu@robohub.edu.gh', department: 'Artificial Intelligence' },
  { staffId: 'RH-L003', fullName: 'Mr Kofi Mensah', email: 'k.mensah@robohub.edu.gh', department: 'Mathematics' },
  { staffId: 'RH-L004', fullName: 'Dr Abena Boateng', email: 'a.boateng@robohub.edu.gh', department: 'Computer Engineering' },
]

const STUDENT_NAMES = [
  'Kwesi Nkrumah', 'Akosua Frimpong', 'Yaw Darko', 'Adjoa Nyarko', 'Kojo Antwi',
  'Afi Serwaa', 'Samuel Tetteh', 'Nana Yeboah', 'Priscilla Adjei', 'Emmanuel Doe',
  'Rita Quaye', 'Isaac Larbi', 'Gideon Ofori', 'Mercy Aidoo', 'Selorm Agbeko',
  'Naa Adjeley Mensimah', 'Paa Kwesi Bonsu', 'Linda Appiah', 'Daniel Asare',
  'Josephine Kwarteng', 'Bright Agyeman', 'Hannah Danso', 'Michael Bamfo',
  'Sandra Oduro', 'Elikem Attipoe', 'Zainab Iddrisu', 'Kwabena Osei',
  'Efua Amankwah', 'Jonathan Quist', 'Fatima Abdulai',
]

const PROGRAMMES = [
  { programme: 'BSc Robotics Engineering', department: 'Robotics Engineering', prefix: 'ROB' },
  { programme: 'BSc Computer Science', department: 'Computer Science', prefix: 'CSC' },
  { programme: 'BSc Computer Engineering', department: 'Computer Engineering', prefix: 'CEN' },
  { programme: 'BSc Mathematics', department: 'Mathematics', prefix: 'MAT' },
]

export async function buildSeed(): Promise<Database> {
  /* ---------------- Academic calendar ---------------- */

  const academicYearId = uid('ay')
  const semesterId = uid('sem')

  const academicYears = [{
    id: academicYearId,
    name: '2025/2026',
    startDate: iso(at(daysAgo(70), 0)),
    endDate: iso(at(daysAhead(200), 0)),
    isCurrent: true,
  }]

  const semesters = [{
    id: semesterId,
    academicYearId,
    name: 'First Semester' as const,
    startDate: iso(at(daysAgo(70), 0)),
    endDate: iso(at(daysAhead(110), 0)),
    isCurrent: true,
  }]

  /* ---------------- Classrooms ---------------- */

  const classrooms = [
    { code: 'ENG-A101', name: 'Engineering Block A', building: 'Engineering Block', capacity: 120 },
    { code: 'ENG-B205', name: 'Engineering Block B', building: 'Engineering Block', capacity: 90 },
    { code: 'SCI-C310', name: 'Science Complex', building: 'Science Complex', capacity: 150 },
    { code: 'LAB-R002', name: 'Robotics Laboratory', building: 'Innovation Hub', capacity: 40 },
  ].map((c) => ({ ...c, id: uid('rm'), createdAt: iso(daysAgo(68)) }))

  /* ---------------- Beacons ---------------- */

  const beacons = ['RH-B001', 'RH-B002', 'RH-B003', 'RH-B004'].map((deviceId, i) => ({
    id: uid('bcn'),
    deviceId,
    name: `ROBOHUB Beacon ${String(i + 1).padStart(3, '0')}`,
    hardware: 'ESP32',
    status: 'active' as const,
    batteryLevel: [87, 64, 92, 41][i],
    bleAdvertising: i !== 3,
    wifiConnected: i !== 2,
    lastSeenAt: iso(new Date(Date.now() - (i + 1) * 90_000)),
    currentClassroomId: i < classrooms.length ? classrooms[i].id : null,
    createdAt: iso(daysAgo(66)),
  }))

  /* ---------------- Users, lecturers, students ---------------- */

  /*
   * Every seeded account gets its own verifier and its own random salt — a
   * shared demo salt would make one leaked digest reusable across accounts.
   */
  async function staffCredential(password: string) {
    const verifier = await createSecret(password)
    return { passwordHash: verifier.hash, passwordSalt: verifier.salt }
  }

  const users: Database['users'] = [
    {
      id: uid('usr'), email: 'super@robohub.edu.gh', ...(await staffCredential('Admin@123')),
      role: 'super_admin', status: 'active', displayName: 'System Super Administrator',
      createdAt: iso(daysAgo(70)),
    },
    {
      id: uid('usr'), email: 'admin@robohub.edu.gh', ...(await staffCredential('Admin@123')),
      role: 'admin', status: 'active', displayName: 'Platform Administrator',
      createdAt: iso(daysAgo(70)),
    },
  ]

  const lecturers: Lecturer[] = []
  for (const l of LECTURERS) {
    const userId = uid('usr')
    users.push({
      id: userId, email: l.email, ...(await staffCredential('Lecturer@123')),
      role: 'lecturer', status: 'active', displayName: l.fullName,
      createdAt: iso(daysAgo(69)),
    })
    lecturers.push({
      id: uid('lec'), userId, staffId: l.staffId, fullName: l.fullName,
      email: l.email, department: l.department, status: 'active' as const,
      createdAt: iso(daysAgo(69)),
    })
  }

  const students: Student[] = STUDENT_NAMES.map((name, i) => {
    const prog = PROGRAMMES[i % PROGRAMMES.length]
    const year = 2023 + (i % 3)
    const universityId = `RH/${prog.prefix}/${year}/${String(i + 1).padStart(3, '0')}`
    return {
      id: uid('stu'),
      universityId,
      fullName: name,
      universityEmail: `${universityId.toLowerCase().replace(/\//g, '.')}@robohub.edu.gh`,
      programme: prog.programme,
      department: prog.department,
      level: 200 + (i % 3) * 100,
      pinSet: false,
      status: 'active' as const,
      // Registered profile photo for the demo account — display only, it is
      // never used as (or confused with) biometric data.
      photoUrl: i === 0 ? images.studentPortraitNotebook : undefined,
      createdAt: iso(daysAgo(60)),
    }
  })

  /*
   * The first ten students start with an activated account so student sign-in
   * and the attendance PIN gate can be walked through. The PIN itself is
   * never stored — only a PBKDF2 verifier with a per-student salt.
   */
  const DEMO_STUDENT_PIN = '4821'
  for (let i = 0; i < Math.min(10, students.length); i++) {
    const verifier = await createSecret(DEMO_STUDENT_PIN)
    students[i].pinHash = verifier.hash
    students[i].pinSalt = verifier.salt
    students[i].pinSet = true
  }

  /* ---------------- Facial enrolments (biometrics layer) ---------------- */
  /*
   * The demo login (first student) starts WITHOUT a face so first-time
   * enrolment can be demonstrated end to end. Students 2, 3, 5, 6, 8 and 14
   * arrive enrolled so the administrator's biometrics dashboard and the
   * lecturer's live table have realistic data. Their seeded templates are
   * random vectors that never match a live face — a seeded student who
   * attempts face verification correctly fails and can use the
   * lecturer-assisted alternative instead.
   */
  const faceEnrolments: Database['faceEnrolments'] = []
  const biometricTemplates: Database['biometricTemplates'] = []

  const ENROLLED_FACE_XIS = [1, 2, 4, 5, 7, 13]
  for (const xi of ENROLLED_FACE_XIS) {
    const student = students[xi]
    if (!student) continue

    const enrolmentId = uid('fen')
    const templateId = uid('btx')
    const descriptor = new Float32Array(128)
    let state = 0x9e3779b9 ^ ((xi + 1) * 2654435761)
    for (let k = 0; k < 128; k++) {
      state = Math.imul(state ^ (state >>> 16), 2246822519)
      state = Math.imul(state ^ (state >>> 13), 3266489917)
      descriptor[k] = (((state >>> 0) / 4294967295) * 2 - 1) * 0.35
    }

    const enrolledAt = iso(daysAgo(30 - (xi % 7)))
    const encoded = await encodeTemplate(student.id, descriptor)

    faceEnrolments.push({
      id: enrolmentId,
      studentId: student.id,
      status: 'enrolled',
      consent: {
        granted: true,
        version: '2026-01',
        grantedAt: enrolledAt,
        purpose: FACE_CONSENT_PURPOSE,
      },
      enrolledAt,
      updatedAt: enrolledAt,
      sampleCount: 5 + (xi % 3),
      qualityScore: 84 + (xi % 5) * 2,
      templateId,
    })
    biometricTemplates.push({
      id: templateId,
      studentId: student.id,
      faceEnrolmentId: enrolmentId,
      payload: encoded.payload,
      scheme: encoded.scheme,
      modelVersion: 'tiny_face_detector+face_landmark_68+face_recognition',
      createdAt: enrolledAt,
      updatedAt: enrolledAt,
    })
  }

  /* ---------------- Courses & sections ---------------- */

  const courses = [
    { code: 'ROB 201', title: 'Robotics Engineering', lead: 0, creditHours: 3, description: 'Kinematics, actuators and embedded control for mobile robots.' },
    { code: 'AI 202', title: 'Artificial Intelligence', lead: 1, creditHours: 3, description: 'Search, machine learning and intelligent agents.' },
    { code: 'MAT 203', title: 'Engineering Mathematics', lead: 2, creditHours: 4, description: 'Differential equations and linear algebra for engineers.' },
    { code: 'ECE 204', title: 'Digital Electronics', lead: 3, creditHours: 3, description: 'Combinational and sequential logic design.' },
  ].map((c) => ({
    id: uid('crs'),
    code: c.code,
    title: c.title,
    leadLecturerId: lecturers[c.lead].id,
    creditHours: c.creditHours,
    description: c.description,
    createdAt: iso(daysAgo(67)),
  }))

  const sectionSpecs: Array<{
    course: number
    name: string
    lecturer: number
    classroom: number
    capacity: number
    days: number[]
    requiresApproval: boolean
  }> = [
    { course: 0, name: 'Group A', lecturer: 0, classroom: 3, capacity: 80, days: [1, 3], requiresApproval: false },
    { course: 0, name: 'Group B', lecturer: 0, classroom: 0, capacity: 75, days: [2], requiresApproval: false },
    { course: 1, name: 'Group A', lecturer: 1, classroom: 2, capacity: 65, days: [2, 4], requiresApproval: true },
    { course: 2, name: 'Group B', lecturer: 2, classroom: 1, capacity: 100, days: [1, 4], requiresApproval: false },
    { course: 3, name: 'Group A', lecturer: 3, classroom: 1, capacity: 60, days: [5], requiresApproval: false },
  ]

  const sections: CourseSection[] = sectionSpecs.map((s) => ({
    id: uid('sec'),
    courseId: courses[s.course].id,
    name: s.name,
    lecturerId: lecturers[s.lecturer].id,
    classroomId: classrooms[s.classroom].id,
    academicYearId,
    semesterId,
    capacity: s.capacity,
    schedule: s.days.map((day) => ({ day, startTime: '09:00', endTime: '11:00' })),
    requiresApproval: s.requiresApproval,
    isArchived: false,
    createdAt: iso(daysAgo(65)),
  }))

  /* ---------------- Enrolments ---------------- */

  const enrolments: ClassEnrolment[] = []
  sections.forEach((section, si) => {
    // Deterministic-ish spread: each student joins 1–2 sections.
    students.forEach((student, xi) => {
      const joins = (xi + si) % 3 !== 0
      if (!joins) return
      let status: ClassEnrolment['status'] = 'enrolled'
      if (section.requiresApproval && xi % 7 === 0) status = 'pending'
      else if (xi % 19 === 0) status = 'rejected'
      else if (xi % 23 === 0) status = 'withdrawn'

      enrolments.push({
        id: uid('enr'),
        courseSectionId: section.id,
        studentId: student.id,
        status,
        source: 'invitation',
        requestedAt: iso(daysAgo(40 - (xi % 10))),
        decidedAt: status === 'pending' ? undefined : iso(daysAgo(39 - (xi % 10))),
        decidedById: lecturers[sectionSpecs[si].lecturer].userId,
      })
    })
  })

  /* ---------------- Enrolment invitation (one per class) ---------------- */

  const invitations: EnrolmentInvitation[] = sections.slice(0, 3).map((section, i) => ({
    id: uid('inv'),
    courseSectionId: section.id,
    lecturerId: section.lecturerId,
    academicYearId,
    semesterId,
    // Cryptographically random, one per class — not a patterned string.
    token: secureToken(20),
    enrolmentDeadline: iso(daysAhead(14 + i)),
    isActive: true,
    createdAt: iso(daysAgo(30 - i)),
    expiresAt: iso(daysAhead(30 - i)),
    viewCount: 12 + i * 9,
  }))

  /* ---------------- Attendance sessions & records ---------------- */

  const sessions: AttendanceSession[] = []
  const records: AttendanceRecord[] = []

  const enrolledFor = (sectionId: string) =>
    enrolments.filter((e) => e.courseSectionId === sectionId && e.status === 'enrolled')

  // One live session so the lecturer dashboard has real-time data to show.
  const liveSection = sections[0]
  const liveBeacon = beacons[0]
  const liveStart = new Date(Date.now() - 12 * 60_000)
  const liveEnd = new Date(liveStart.getTime() + 45 * 60_000)

  const liveSession: AttendanceSession = {
    id: uid('ses'),
    courseSectionId: liveSection.id,
    classroomId: liveSection.classroomId,
    beaconId: liveBeacon.id,
    lecturerId: liveSection.lecturerId,
    status: 'active',
    startsAt: iso(liveStart),
    endsAt: iso(liveEnd),
    durationMinutes: 45,
    qrToken: `live_${Date.now().toString(36)}`,
    qrTokenVersion: 1,
    qrExpiresAt: iso(new Date(Date.now() + 4 * 60_000)),
    createdAt: iso(liveStart),
  }
  sessions.push(liveSession)

  // A handful of present students on the live session.
  enrolledFor(liveSection.id).slice(0, 4).forEach((e, i) => {
    const faceEnrolled = faceEnrolments.some((f) => f.studentId === e.studentId)
    records.push({
      id: uid('rec'),
      session_id: liveSession.id,
      courseSectionId: liveSection.id,
      studentId: e.studentId,
      status: 'present',
      recordedAt: iso(new Date(liveStart.getTime() + (i + 1) * 70_000)),
      reference: `RH-ATT-${(9000 + i).toString()}`,
      verificationMethod: 'ble-simulated',
      beaconDeviceId: liveBeacon.deviceId,
      rssi: -48 - i * 3,
      faceVerification: faceEnrolled
        ? {
            verified: true,
            method: 'face' as const,
            similarity: 63 + i * 3,
            threshold: 50,
            verifiedAt: iso(new Date(liveStart.getTime() + (i + 1) * 65_000)),
            attemptNo: 1,
          }
        : undefined,
    })
  })

  /* ---------------- Check-in stages & face attempts (live session) ------ */
  /*
   * One student parked at every stage so the lecturer's live table shows
   * each badge — Waiting, QR Verified, Beacon Verified, Face Verification
   * Pending, Identity Verified — plus a failure with its attempt audit.
   */

  const checkIns: Database['checkIns'] = []
  const faceAttempts: Database['faceAttempts'] = []
  const stageAt = (minutes: number) => iso(new Date(liveStart.getTime() + minutes * 60_000))

  const seedCheckIn = (
    xi: number,
    stage: Database['checkIns'][number]['stage'],
    extra: Partial<Database['checkIns'][number]> = {},
  ) => {
    const student = students[xi]
    if (!student) return
    checkIns.push({
      id: uid('chk'),
      sessionId: liveSession.id,
      studentId: student.id,
      stage,
      attemptCount: 0,
      qrVerifiedAt: stageAt(2),
      updatedAt: stageAt(10),
      ...extra,
    })
  }

  seedCheckIn(7, 'face_pending', { attemptCount: 2, beaconVerifiedAt: stageAt(4) })
  seedCheckIn(8, 'qr')
  seedCheckIn(10, 'beacon', { beaconVerifiedAt: stageAt(5) })
  seedCheckIn(11, 'failed', {
    beaconVerifiedAt: stageAt(5),
    failedAt: stageAt(6),
    failureReason: 'No classroom beacon was heard. Move closer and retry.',
  })
  seedCheckIn(13, 'identity', { beaconVerifiedAt: stageAt(3), faceVerifiedAt: stageAt(7) })

  const seedAttempt = (
    xi: number,
    outcome: Database['faceAttempts'][number]['outcome'],
    attemptNo: number,
    similarity: number,
    at: string,
    reason: string,
    liveness: 'pass' | 'fail' | 'unknown' = 'pass',
  ) => {
    const student = students[xi]
    if (!student) return
    faceAttempts.push({
      id: uid('fat'),
      sessionId: liveSession.id,
      studentId: student.id,
      outcome,
      similarity,
      threshold: 50,
      liveness,
      reason,
      attemptNo,
      decidedBy: 'service',
      createdAt: at,
    })
  }

  seedAttempt(7, 'fail', 1, 34, stageAt(8), 'Your live face did not match your registered identity closely enough.')
  seedAttempt(7, 'fail', 2, 39, stageAt(9), 'Your live face did not match your registered identity closely enough.')
  seedAttempt(13, 'pass', 1, 67, stageAt(7), 'Live face matched your registered identity.')

  // Five weeks of history for charts, rosters and reports.
  for (let week = 1; week <= 5; week++) {
    sections.forEach((section, si) => {
      const spec = sectionSpecs[si]
      const day = spec.days[0]
      const base = daysAgo(week * 7 + ((day + 6) % 7))
      const start = at(base, 9, 0)
      const beacon = beacons[si % beacons.length]
      const session: AttendanceSession = {
        id: uid('ses'),
        courseSectionId: section.id,
        classroomId: section.classroomId,
        beaconId: beacon.id,
        lecturerId: section.lecturerId,
        status: 'ended',
        startsAt: iso(start),
        endsAt: iso(new Date(start.getTime() + 60 * 60_000)),
        durationMinutes: 60,
        qrToken: `hist_${week}_${si}`,
        qrTokenVersion: 1,
        qrExpiresAt: iso(new Date(start.getTime() + 60 * 60_000)),
        createdAt: iso(start),
        endedAt: iso(new Date(start.getTime() + 60 * 60_000)),
      }
      sessions.push(session)

      enrolledFor(section.id).forEach((e, xi) => {
        // ~78% attendance, deterministic per student/session.
        const present = (xi * 13 + week * 7 + si) % 100 < 78
        records.push({
          id: uid('rec'),
          session_id: session.id,
          courseSectionId: section.id,
          studentId: e.studentId,
          status: present ? 'present' : 'failed',
          recordedAt: iso(new Date(start.getTime() + ((xi % 20) + 1) * 60_000)),
          reference: `RH-ATT-${week}${si}${String(xi).padStart(3, '0')}`,
          verificationMethod: 'ble-simulated',
          beaconDeviceId: beacon.deviceId,
          rssi: present ? -45 - ((xi * 5) % 30) : null,
        })
      })
    })
  }

  /* ---------------- Notifications & audit ---------------- */

  const lecturerUser = lecturers[0].userId!
  const notifications: Database['notifications'] = [
    {
      id: uid('ntf'), userId: lecturerUser, role: 'lecturer', type: 'session_started',
      title: 'Attendance session started',
      body: `${courses[0].code} ${liveSection.name} — session is live for 45 minutes.`,
      read: false, createdAt: iso(liveStart), href: '/lecturer/live',
    },
    {
      id: uid('ntf'), userId: lecturerUser, role: 'lecturer', type: 'enrolment_requested',
      title: 'New enrolment requests',
      body: '3 students are waiting for approval in Artificial Intelligence Group A.',
      read: false, createdAt: iso(daysAgo(1)), href: '/lecturer/enrolments',
    },
    {
      id: uid('ntf'), userId: 'role:admin', role: 'admin', type: 'beacon_offline',
      title: 'Beacon RH-B004 reporting low battery',
      body: 'Battery at 41% and Wi-Fi disconnected. Schedule a charge before the next session.',
      read: false, createdAt: iso(daysAgo(0.2)), href: '/admin/devices',
    },
    {
      id: uid('ntf'), userId: 'role:admin', role: 'admin', type: 'system',
      title: 'Welcome to ROBOHUB Attendance',
      body: 'Complete the first-run setup to record your institution details.',
      read: false, createdAt: iso(daysAgo(68)), href: '/admin/settings',
    },
  ]

  const audit: Database['audit'] = [
    {
      id: uid('aud'), actorId: lecturerUser, actorRole: 'lecturer', actorName: LECTURERS[0].fullName,
      action: 'session.start', entity: 'attendance_session', entityId: liveSession.id,
      detail: `Started ${courses[0].code} ${liveSection.name} using beacon ${liveBeacon.deviceId}`,
      createdAt: iso(liveStart),
    },
    {
      id: uid('aud'), actorId: 'system', actorRole: 'super_admin', actorName: 'System',
      action: 'store.seed', entity: 'database', entityId: 'v1',
      detail: 'Seeded sample demonstration data', createdAt: iso(daysAgo(70)),
    },
  ]

  /* ---------------- Settings ---------------- */

  const settings: Database['settings'] = {
    // Intentionally blank — the administrator supplies these on first run.
    institutionName: '',
    institutionTagline: '',
    logoUploaded: false,
    academicYearId,
    semesterId,
    defaultDurationMinutes: 45,
    qrExpiryMinutes: 4,
    requiresEnrolmentApproval: false,
    attendanceWindowSizeMinutes: 15,
    minRssi: -85,
    setupComplete: false,
    biometric: defaultBiometricSettings(),
  }

  return {
    version: STORAGE_VERSION,
    users,
    students,
    lecturers,
    academicYears,
    semesters,
    courses,
    sections,
    enrolments,
    invitations,
    classrooms,
    beacons,
    sessions,
    records,
    notifications,
    audit,
    settings,
    faceEnrolments,
    biometricTemplates,
    faceAttempts,
    checkIns,
  }
}
