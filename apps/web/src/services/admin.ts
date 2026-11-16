import { createSecret } from '@/store/credentials'
import { uid } from '@/store/db'
import type {
  AcademicYear,
  Beacon,
  Classroom,
  Course,
  CourseSection,
  Database,
  Lecturer,
  Semester,
  Student,
  SystemSettings,
  User,
} from '@/store/types'
import { logAudit, ServiceError, type Actor } from './core'

/* ------------------------------------------------------------------ */
/* Students                                                            */
/* ------------------------------------------------------------------ */

export interface StudentInput {
  universityId: string
  fullName: string
  universityEmail: string
  programme: string
  department: string
  level: number
}

function normaliseId(value: string): string {
  return value.trim().toUpperCase()
}

export function createStudent(draft: Database, input: StudentInput, actor: Actor): Student {
  const universityId = normaliseId(input.universityId)
  if (!universityId) throw new ServiceError('University ID is required.')
  if (!input.fullName.trim()) throw new ServiceError('Full name is required.')
  if (draft.students.some((s) => normaliseId(s.universityId) === universityId)) {
    throw new ServiceError(`A student with ID ${universityId} already exists.`)
  }

  const student: Student = {
    id: uid('stu'),
    universityId,
    fullName: input.fullName.trim(),
    universityEmail:
      input.universityEmail.trim() ||
      `${universityId.toLowerCase().replace(/\//g, '.')}@robohub.edu.gh`,
    programme: input.programme.trim(),
    department: input.department.trim(),
    level: input.level,
    pinSet: false,
    status: 'active',
    createdAt: new Date().toISOString(),
  }

  draft.students.push(student)
  logAudit(draft, {
    ...actor,
    action: 'student.create',
    entity: 'student',
    entityId: student.id,
    detail: `Added ${student.universityId} — ${student.fullName}`,
  })
  return student
}

export function updateStudent(
  draft: Database,
  id: string,
  patch: Partial<StudentInput> & { status?: Student['status']; level?: number },
  actor: Actor,
): Student {
  const student = draft.students.find((s) => s.id === id)
  if (!student) throw new ServiceError('Student not found.')

  if (patch.universityId) {
    const next = normaliseId(patch.universityId)
    if (draft.students.some((s) => s.id !== id && normaliseId(s.universityId) === next)) {
      throw new ServiceError(`A student with ID ${next} already exists.`)
    }
    student.universityId = next
  }
  if (patch.fullName !== undefined) student.fullName = patch.fullName.trim()
  if (patch.universityEmail !== undefined) student.universityEmail = patch.universityEmail.trim()
  if (patch.programme !== undefined) student.programme = patch.programme.trim()
  if (patch.department !== undefined) student.department = patch.department.trim()
  if (patch.level !== undefined) student.level = patch.level
  if (patch.status !== undefined) student.status = patch.status

  logAudit(draft, {
    ...actor,
    action: 'student.update',
    entity: 'student',
    entityId: id,
    detail: `Updated ${student.universityId}`,
  })
  return student
}

/** Administrators may clear a PIN after verifying the student in person. */
export async function resetStudentPin(
  draft: Database,
  id: string,
  newPin: string,
  actor: Actor,
): Promise<void> {
  const student = draft.students.find((s) => s.id === id)
  if (!student) throw new ServiceError('Student not found.')
  if (newPin.trim().length < 4) throw new ServiceError('PIN must be at least 4 digits.')

  const verifier = await createSecret(newPin.trim())
  student.pinHash = verifier.hash
  student.pinSalt = verifier.salt
  student.pinSet = true

  let user = draft.users.find((u) => u.id === student.userId)
  if (!user) {
    user = {
      id: uid('usr'),
      email: student.universityEmail,
      passwordHash: verifier.hash,
      passwordSalt: verifier.salt,
      role: 'student',
      status: 'active',
      displayName: student.fullName,
      createdAt: new Date().toISOString(),
    }
    draft.users.push(user)
    student.userId = user.id
  } else {
    user.passwordHash = verifier.hash
    user.passwordSalt = verifier.salt
  }

  logAudit(draft, {
    ...actor,
    action: 'student.pin_reset',
    entity: 'student',
    entityId: id,
    detail: `Reset PIN for ${student.universityId} (audited)`,
  })
}

/* ------------------------------------------------------------------ */
/* Lecturers & staff accounts                                          */
/* ------------------------------------------------------------------ */

export interface LecturerInput {
  staffId: string
  fullName: string
  email: string
  department: string
}

export async function createLecturer(
  draft: Database,
  input: LecturerInput,
  actor: Actor,
  password = 'Lecturer@123',
): Promise<Lecturer> {
  const email = input.email.trim().toLowerCase()
  if (!email) throw new ServiceError('Email address is required.')
  if (draft.users.some((u) => u.email.toLowerCase() === email)) {
    throw new ServiceError('An account with that email already exists.')
  }
  if (draft.lecturers.some((l) => l.staffId.toLowerCase() === input.staffId.trim().toLowerCase())) {
    throw new ServiceError(`Staff ID ${input.staffId} is already registered.`)
  }

  const verifier = await createSecret(password)
  const user: User = {
    id: uid('usr'),
    email,
    passwordHash: verifier.hash,
    passwordSalt: verifier.salt,
    role: 'lecturer',
    status: 'active',
    displayName: input.fullName.trim(),
    createdAt: new Date().toISOString(),
  }
  draft.users.push(user)

  const lecturer: Lecturer = {
    id: uid('lec'),
    userId: user.id,
    staffId: input.staffId.trim(),
    fullName: input.fullName.trim(),
    email,
    department: input.department.trim(),
    status: 'active',
    createdAt: new Date().toISOString(),
  }
  draft.lecturers.push(lecturer)

  logAudit(draft, {
    ...actor,
    action: 'lecturer.create',
    entity: 'lecturer',
    entityId: lecturer.id,
    detail: `Added ${lecturer.fullName} (${lecturer.staffId})`,
  })
  return lecturer
}

export function updateLecturer(
  draft: Database,
  id: string,
  patch: Partial<LecturerInput> & { status?: Lecturer['status'] },
  actor: Actor,
): Lecturer {
  const lecturer = draft.lecturers.find((l) => l.id === id)
  if (!lecturer) throw new ServiceError('Lecturer not found.')

  if (patch.staffId) lecturer.staffId = patch.staffId.trim()
  if (patch.fullName) lecturer.fullName = patch.fullName.trim()
  if (patch.department) lecturer.department = patch.department.trim()
  if (patch.status) lecturer.status = patch.status
  if (patch.email) {
    const email = patch.email.trim().toLowerCase()
    if (draft.users.some((u) => u.id !== lecturer.userId && u.email.toLowerCase() === email)) {
      throw new ServiceError('An account with that email already exists.')
    }
    lecturer.email = email
    const user = draft.users.find((u) => u.id === lecturer.userId)
    if (user) user.email = email
  }

  logAudit(draft, {
    ...actor,
    action: 'lecturer.update',
    entity: 'lecturer',
    entityId: id,
    detail: `Updated ${lecturer.fullName}`,
  })
  return lecturer
}

/* ------------------------------------------------------------------ */
/* Courses & sections                                                  */
/* ------------------------------------------------------------------ */

export function createCourse(
  draft: Database,
  input: { code: string; title: string; creditHours: number; description?: string; leadLecturerId: string },
  actor: Actor,
): Course {
  const code = input.code.trim().toUpperCase()
  if (!code) throw new ServiceError('Course code is required.')
  if (draft.courses.some((c) => c.code.toUpperCase() === code)) {
    throw new ServiceError(`Course ${code} already exists.`)
  }
  if (!draft.lecturers.some((l) => l.id === input.leadLecturerId)) {
    throw new ServiceError('Select a lead lecturer.')
  }

  const course: Course = {
    id: uid('crs'),
    code,
    title: input.title.trim(),
    leadLecturerId: input.leadLecturerId,
    creditHours: input.creditHours,
    description: input.description?.trim(),
    createdAt: new Date().toISOString(),
  }
  draft.courses.push(course)

  logAudit(draft, {
    ...actor,
    action: 'course.create',
    entity: 'course',
    entityId: course.id,
    detail: `Created ${course.code} — ${course.title}`,
  })
  return course
}

export function updateCourse(
  draft: Database,
  id: string,
  patch: Partial<{ title: string; creditHours: number; description: string; leadLecturerId: string }>,
  actor: Actor,
): Course {
  const course = draft.courses.find((c) => c.id === id)
  if (!course) throw new ServiceError('Course not found.')

  if (patch.title !== undefined) course.title = patch.title.trim()
  if (patch.creditHours !== undefined) course.creditHours = patch.creditHours
  if (patch.description !== undefined) course.description = patch.description
  if (patch.leadLecturerId !== undefined) course.leadLecturerId = patch.leadLecturerId

  logAudit(draft, {
    ...actor,
    action: 'course.update',
    entity: 'course',
    entityId: id,
    detail: `Updated ${course.code}`,
  })
  return course
}

export interface SectionInput {
  courseId: string
  name: string
  lecturerId: string
  classroomId: string
  capacity: number
  schedule: CourseSection['schedule']
  requiresApproval: boolean
}

export function createSection(draft: Database, input: SectionInput, actor: Actor): CourseSection {
  if (!draft.courses.some((c) => c.id === input.courseId)) throw new ServiceError('Select a course.')
  if (!draft.lecturers.some((l) => l.id === input.lecturerId)) throw new ServiceError('Select a lecturer.')
  if (!draft.classrooms.some((c) => c.id === input.classroomId)) throw new ServiceError('Select a classroom.')
  if (!input.name.trim()) throw new ServiceError('Section name is required.')

  const year = draft.academicYears.find((y) => y.isCurrent)
  const semester = draft.semesters.find((s) => s.isCurrent)
  if (!year || !semester) throw new ServiceError('Set a current academic year and semester first.')

  const section: CourseSection = {
    id: uid('sec'),
    courseId: input.courseId,
    name: input.name.trim(),
    lecturerId: input.lecturerId,
    classroomId: input.classroomId,
    academicYearId: year.id,
    semesterId: semester.id,
    capacity: input.capacity,
    schedule: input.schedule,
    requiresApproval: input.requiresApproval,
    isArchived: false,
    createdAt: new Date().toISOString(),
  }

  draft.sections.push(section)
  logAudit(draft, {
    ...actor,
    action: 'section.create',
    entity: 'course_section',
    entityId: section.id,
    detail: `Created ${section.name}`,
  })
  return section
}

export function updateSection(
  draft: Database,
  id: string,
  patch: Partial<SectionInput> & { isArchived?: boolean },
  actor: Actor,
): CourseSection {
  const section = draft.sections.find((s) => s.id === id)
  if (!section) throw new ServiceError('Class not found.')

  if (patch.courseId) section.courseId = patch.courseId
  if (patch.name) section.name = patch.name.trim()
  if (patch.lecturerId) section.lecturerId = patch.lecturerId
  if (patch.classroomId) section.classroomId = patch.classroomId
  if (patch.capacity !== undefined) section.capacity = patch.capacity
  if (patch.schedule) section.schedule = patch.schedule
  if (patch.requiresApproval !== undefined) section.requiresApproval = patch.requiresApproval
  if (patch.isArchived !== undefined) section.isArchived = patch.isArchived

  logAudit(draft, {
    ...actor,
    action: patch.isArchived === true ? 'section.archive' : 'section.update',
    entity: 'course_section',
    entityId: id,
    detail: `Updated ${section.name}`,
  })
  return section
}

/* ------------------------------------------------------------------ */
/* Classrooms                                                          */
/* ------------------------------------------------------------------ */

export function createClassroom(
  draft: Database,
  input: { code: string; name: string; building: string; capacity: number },
  actor: Actor,
): Classroom {
  const code = input.code.trim().toUpperCase()
  if (!code) throw new ServiceError('Room code is required.')
  if (draft.classrooms.some((c) => c.code.toUpperCase() === code)) {
    throw new ServiceError(`Room ${code} already exists.`)
  }

  const room: Classroom = {
    id: uid('rm'),
    code,
    name: input.name.trim(),
    building: input.building.trim(),
    capacity: input.capacity,
    createdAt: new Date().toISOString(),
  }
  draft.classrooms.push(room)

  logAudit(draft, {
    ...actor,
    action: 'classroom.create',
    entity: 'classroom',
    entityId: room.id,
    detail: `Added ${room.code} — ${room.name}`,
  })
  return room
}

export function updateClassroom(
  draft: Database,
  id: string,
  patch: Partial<{ code: string; name: string; building: string; capacity: number }>,
  actor: Actor,
): Classroom {
  const room = draft.classrooms.find((c) => c.id === id)
  if (!room) throw new ServiceError('Room not found.')

  if (patch.code) {
    const next = patch.code.trim().toUpperCase()
    if (draft.classrooms.some((c) => c.id !== id && c.code.toUpperCase() === next)) {
      throw new ServiceError(`Room ${next} already exists.`)
    }
    room.code = next
  }
  if (patch.name !== undefined) room.name = patch.name.trim()
  if (patch.building !== undefined) room.building = patch.building.trim()
  if (patch.capacity !== undefined) room.capacity = patch.capacity

  logAudit(draft, {
    ...actor,
    action: 'classroom.update',
    entity: 'classroom',
    entityId: id,
    detail: `Updated ${room.code}`,
  })
  return room
}

export function deleteClassroom(draft: Database, id: string, actor: Actor): void {
  const room = draft.classrooms.find((c) => c.id === id)
  if (!room) throw new ServiceError('Room not found.')

  const inUse =
    draft.sections.some((s) => s.classroomId === id && !s.isArchived) ||
    draft.sessions.some((s) => s.classroomId === id && s.status !== 'ended')

  if (inUse) {
    throw new ServiceError(`${room.code} is assigned to a class or a past session and cannot be deleted.`)
  }

  draft.classrooms = draft.classrooms.filter((c) => c.id !== id)
  draft.beacons.forEach((b) => {
    if (b.currentClassroomId === id) b.currentClassroomId = null
  })

  logAudit(draft, {
    ...actor,
    action: 'classroom.delete',
    entity: 'classroom',
    entityId: id,
    detail: `Removed ${room.code}`,
  })
}

/* ------------------------------------------------------------------ */
/* Beacons                                                             */
/* ------------------------------------------------------------------ */

export function registerBeacon(
  draft: Database,
  input: { deviceId: string; name: string; hardware: string; classroomId: string | null },
  actor: Actor,
): Beacon {
  const deviceId = input.deviceId.trim().toUpperCase()
  if (!deviceId) throw new ServiceError('Device ID is required.')
  if (draft.beacons.some((b) => b.deviceId.toUpperCase() === deviceId)) {
    throw new ServiceError(`Beacon ${deviceId} is already registered.`)
  }

  const beacon: Beacon = {
    id: uid('bcn'),
    deviceId,
    name: input.name.trim() || `ROBOHUB Beacon ${deviceId}`,
    hardware: input.hardware.trim() || 'ESP32',
    status: 'registered',
    batteryLevel: null,
    bleAdvertising: false,
    wifiConnected: false,
    lastSeenAt: null,
    currentClassroomId: input.classroomId,
    createdAt: new Date().toISOString(),
  }

  draft.beacons.push(beacon)
  logAudit(draft, {
    ...actor,
    action: 'beacon.register',
    entity: 'beacon',
    entityId: beacon.id,
    detail: `Registered ${beacon.deviceId}`,
  })
  return beacon
}

export function updateBeacon(
  draft: Database,
  id: string,
  patch: Partial<{ name: string; hardware: string; status: Beacon['status']; classroomId: string | null; batteryLevel: number | null; bleAdvertising: boolean; wifiConnected: boolean }>,
  actor: Actor,
): Beacon {
  const beacon = draft.beacons.find((b) => b.id === id)
  if (!beacon) throw new ServiceError('Beacon not found.')

  if (patch.name !== undefined) beacon.name = patch.name
  if (patch.hardware !== undefined) beacon.hardware = patch.hardware
  if (patch.status !== undefined) beacon.status = patch.status
  if (patch.classroomId !== undefined) beacon.currentClassroomId = patch.classroomId
  if (patch.batteryLevel !== undefined) beacon.batteryLevel = patch.batteryLevel
  if (patch.bleAdvertising !== undefined) beacon.bleAdvertising = patch.bleAdvertising
  if (patch.wifiConnected !== undefined) beacon.wifiConnected = patch.wifiConnected
  beacon.lastSeenAt = new Date().toISOString()

  logAudit(draft, {
    ...actor,
    action: 'beacon.update',
    entity: 'beacon',
    entityId: id,
    detail: `Updated ${beacon.deviceId}${patch.status ? ` → ${patch.status}` : ''}`,
  })
  return beacon
}

export function revokeBeacon(draft: Database, id: string, actor: Actor): void {
  const beacon = draft.beacons.find((b) => b.id === id)
  if (!beacon) throw new ServiceError('Beacon not found.')

  const running = draft.sessions.find(
    (s) => s.beaconId === id && (s.status === 'active' || s.status === 'paused'),
  )
  if (running) throw new ServiceError(`${beacon.deviceId} is running a live session.`)

  beacon.status = 'revoked'
  beacon.bleAdvertising = false
  beacon.currentClassroomId = null

  logAudit(draft, {
    ...actor,
    action: 'beacon.revoke',
    entity: 'beacon',
    entityId: id,
    detail: `Revoked ${beacon.deviceId}`,
  })
}

/* ------------------------------------------------------------------ */
/* Academic calendar                                                   */
/* ------------------------------------------------------------------ */

export function createAcademicYear(
  draft: Database,
  input: { name: string; startDate: string; endDate: string },
  actor: Actor,
): AcademicYear {
  if (!input.name.trim()) throw new ServiceError('Year name is required.')
  if (draft.academicYears.some((y) => y.name === input.name.trim())) {
    throw new ServiceError('That academic year already exists.')
  }

  const year: AcademicYear = {
    id: uid('ay'),
    name: input.name.trim(),
    startDate: input.startDate,
    endDate: input.endDate,
    isCurrent: false,
  }
  draft.academicYears.push(year)

  logAudit(draft, {
    ...actor,
    action: 'year.create',
    entity: 'academic_year',
    entityId: year.id,
    detail: `Created academic year ${year.name}`,
  })
  return year
}

export function setCurrentAcademicYear(draft: Database, id: string, actor: Actor): void {
  const year = draft.academicYears.find((y) => y.id === id)
  if (!year) throw new ServiceError('Academic year not found.')

  draft.academicYears.forEach((y) => (y.isCurrent = y.id === id))
  draft.semesters.forEach((s) => {
    if (s.academicYearId !== id) s.isCurrent = false
  })
  const first = draft.semesters.find((s) => s.academicYearId === id)
  if (first) {
    draft.semesters.forEach((s) => (s.isCurrent = s.id === first.id))
    draft.settings.semesterId = first.id
  }
  draft.settings.academicYearId = id

  logAudit(draft, {
    ...actor,
    action: 'year.set_current',
    entity: 'academic_year',
    entityId: id,
    detail: `${year.name} is now the active academic year`,
  })
}

export function createSemester(
  draft: Database,
  input: { academicYearId: string; name: Semester['name']; startDate: string; endDate: string },
  actor: Actor,
): Semester {
  if (!draft.academicYears.some((y) => y.id === input.academicYearId)) {
    throw new ServiceError('Academic year not found.')
  }
  const semester: Semester = {
    id: uid('sem'),
    ...input,
    isCurrent: false,
  }
  draft.semesters.push(semester)

  logAudit(draft, {
    ...actor,
    action: 'semester.create',
    entity: 'semester',
    entityId: semester.id,
    detail: `Created ${semester.name}`,
  })
  return semester
}

export function setCurrentSemester(draft: Database, id: string, actor: Actor): void {
  const semester = draft.semesters.find((s) => s.id === id)
  if (!semester) throw new ServiceError('Semester not found.')

  draft.semesters.forEach((s) => (s.isCurrent = s.id === id))
  draft.settings.semesterId = id

  logAudit(draft, {
    ...actor,
    action: 'semester.set_current',
    entity: 'semester',
    entityId: id,
    detail: `${semester.name} is now the active semester`,
  })
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export function saveSettings(
  draft: Database,
  patch: Partial<SystemSettings>,
  actor: Actor,
): SystemSettings {
  const before = { ...draft.settings }
  draft.settings = { ...draft.settings, ...patch }

  const changed = (Object.keys(patch) as Array<keyof SystemSettings>)
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(draft.settings[k]))
    .join(', ')

  logAudit(draft, {
    ...actor,
    action: 'settings.update',
    entity: 'system_settings',
    entityId: 'global',
    detail: changed ? `Updated ${changed}` : 'No effective change',
  })

  return draft.settings
}

/* ------------------------------------------------------------------ */
/* Accounts & access                                                   */
/* ------------------------------------------------------------------ */

/**
 * Activate, deactivate or suspend a sign-in account.
 *
 * The change is mirrored onto the linked student/lecturer profile so
 * authentication checks (which read the profile) stay consistent, and it is
 * always audited.
 */
export function setUserStatus(
  draft: Database,
  userId: string,
  status: User['status'],
  actor: Actor,
): User {
  const user = draft.users.find((u) => u.id === userId)
  if (!user) throw new ServiceError('Account not found.')
  if (user.id === actor.id && status !== 'active') {
    throw new ServiceError('You cannot change the status of your own account.')
  }

  user.status = status

  const student = draft.students.find((s) => s.userId === userId)
  if (student) student.status = status
  const lecturer = draft.lecturers.find((l) => l.userId === userId)
  if (lecturer) lecturer.status = status

  logAudit(draft, {
    ...actor,
    action: 'user.status',
    entity: 'user',
    entityId: userId,
    detail: `${user.email} (${user.role}) → ${status}`,
  })

  return user
}

/* ------------------------------------------------------------------ */
/* Dashboard selectors                                                 */
/* ------------------------------------------------------------------ */

export interface PlatformStats {
  students: number
  enrolledStudents: number
  lecturers: number
  courses: number
  sections: number
  classrooms: number
  beacons: number
  sessionsToday: number
  recordsToday: number
  liveSessions: number
  pendingEnrolments: number
  attendanceRate: number
}

export function platformStats(db: Database): PlatformStats {
  const today = new Date().toDateString()
  const isToday = (v: string) => new Date(v).toDateString() === today

  const sessionsWithRecords = db.sessions.filter((s) =>
    db.records.some((r) => r.session_id === s.id),
  )
  const possible = sessionsWithRecords.reduce((acc, s) => {
    const count = db.enrolments.filter(
      (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
    ).length
    return acc + count
  }, 0)
  const present = db.records.filter((r) => r.status === 'present').length

  return {
    students: db.students.filter((s) => s.status === 'active').length,
    enrolledStudents: db.enrolments.filter((e) => e.status === 'enrolled').length,
    lecturers: db.lecturers.filter((l) => l.status === 'active').length,
    courses: db.courses.length,
    sections: db.sections.filter((s) => !s.isArchived).length,
    classrooms: db.classrooms.length,
    beacons: db.beacons.filter((b) => b.status !== 'revoked').length,
    sessionsToday: db.sessions.filter((s) => isToday(s.startsAt)).length,
    recordsToday: db.records.filter((r) => isToday(r.recordedAt)).length,
    liveSessions: db.sessions.filter((s) => s.status === 'active' || s.status === 'paused').length,
    pendingEnrolments: db.enrolments.filter((e) => e.status === 'pending').length,
    attendanceRate: possible ? Math.round((present / possible) * 100) : 0,
  }
}

/** Records needing attention — low battery, offline beacons, stale sessions. */
export function adminAlerts(db: Database): Array<{
  id: string
  tone: 'warning' | 'danger' | 'info'
  title: string
  body: string
  href: string
}> {
  const alerts: Array<{ id: string; tone: 'warning' | 'danger' | 'info'; title: string; body: string; href: string }> = []

  db.beacons
    .filter((b) => b.status !== 'revoked' && b.batteryLevel !== null && b.batteryLevel < 35)
    .forEach((b) =>
      alerts.push({
        id: `battery-${b.id}`,
        tone: 'warning',
        title: `Beacon ${b.deviceId} low battery`,
        body: `Battery at ${b.batteryLevel}%. Charge it before the next session.`,
        href: '/admin/devices',
      }),
    )

  db.beacons
    .filter((b) => b.status !== 'revoked' && !b.bleAdvertising)
    .forEach((b) =>
      alerts.push({
        id: `adv-${b.id}`,
        tone: 'danger',
        title: `Beacon ${b.deviceId} not advertising`,
        body: 'Bluetooth broadcasting is off — students will not be able to verify.',
        href: '/admin/devices',
      }),
    )

  const pending = db.enrolments.filter((e) => e.status === 'pending').length
  if (pending > 0) {
    alerts.push({
      id: 'pending-enrolments',
      tone: 'info',
      title: `${pending} enrolment request${pending === 1 ? '' : 's'} awaiting review`,
      body: 'Students are waiting for approval before their first class.',
      href: '/admin/enrolments',
    })
  }

  if (!db.settings.setupComplete) {
    alerts.push({
      id: 'setup',
      tone: 'info',
      title: 'First-run setup incomplete',
      body: 'Enter your institution details so reports and exports carry the right name.',
      href: '/admin/settings',
    })
  }

  return alerts
}
