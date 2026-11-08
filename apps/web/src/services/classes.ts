import type {
  ClassSchedule,
  ClassView,
  Course,
  CourseSection,
  Database,
  StudentClassView,
} from '@/store/types'
import { percent } from '@/lib/format'
import { createCourse, createSection, updateSection } from './admin'
import { ServiceError, type Actor } from './core'

/** Sections a lecturer is assigned to teach. */
export function sectionsForLecturer(db: Database, lecturerId: string): CourseSection[] {
  return db.sections.filter((s) => s.lecturerId === lecturerId && !s.isArchived)
}

export function sectionById(db: Database, id: string): CourseSection | undefined {
  return db.sections.find((s) => s.id === id)
}

export function courseById(db: Database, id: string): Course | undefined {
  return db.courses.find((c) => c.id === id)
}

/** Attendance rate for one section across all its ended sessions. */
export function sectionAttendanceRate(db: Database, sectionId: string): number {
  const sessionIds = db.sessions
    .filter((s) => s.courseSectionId === sectionId)
    .map((s) => s.id)
  if (sessionIds.length === 0) return 0

  const enrolled = db.enrolments.filter(
    (e) => e.courseSectionId === sectionId && e.status === 'enrolled',
  ).length
  if (enrolled === 0) return 0

  const present = db.records.filter(
    (r) => sessionIds.includes(r.session_id) && r.status === 'present',
  ).length

  return percent(present, enrolled * sessionIds.length)
}

/** Counts by enrolment status for one section. */
export function enrolmentCounts(db: Database, sectionId: string) {
  const rows = db.enrolments.filter((e) => e.courseSectionId === sectionId)
  return {
    enrolled: rows.filter((e) => e.status === 'enrolled').length,
    pending: rows.filter((e) => e.status === 'pending').length,
    rejected: rows.filter((e) => e.status === 'rejected').length,
    withdrawn: rows.filter((e) => e.status === 'withdrawn').length,
    suspended: rows.filter((e) => e.status === 'suspended').length,
    total: rows.length,
  }
}

/** Next scheduled lecture for a section, based on its weekly schedule. */
export function nextClassAt(section: CourseSection): string | null {
  if (section.schedule.length === 0) return null

  const now = new Date()
  let best: Date | null = null

  for (const slot of section.schedule) {
    for (let offset = 0; offset < 8; offset++) {
      const d = new Date(now)
      d.setDate(now.getDate() + offset)
      d.setHours(0, 0, 0, 0)
      const dayDiff = (slot.day - d.getDay() + 7) % 7
      d.setDate(d.getDate() + dayDiff)

      const [h, m] = slot.startTime.split(':').map(Number)
      d.setHours(h, m, 0, 0)

      if (d.getTime() <= now.getTime()) continue
      if (!best || d.getTime() < best.getTime()) best = d
      break
    }
  }

  return best ? best.toISOString() : null
}

/** Full projection used by the lecturer "My Classes" cards. */
export function classView(db: Database, section: CourseSection): ClassView | null {
  const course = courseById(db, section.courseId)
  const lecturer = db.lecturers.find((l) => l.id === section.lecturerId)
  const classroom = db.classrooms.find((c) => c.id === section.classroomId)
  if (!course || !lecturer || !classroom) return null

  const counts = enrolmentCounts(db, section.id)
  const sessionCount = db.sessions.filter((s) => s.courseSectionId === section.id).length

  const sessionIds = db.sessions
    .filter((s) => s.courseSectionId === section.id)
    .map((s) => s.id)
  const attendedByPresent = db.records.filter(
    (r) => sessionIds.includes(r.session_id) && r.status === 'present',
  ).length

  const invitation =
    db.invitations.find(
      (i) => i.courseSectionId === section.id && i.isActive && !i.revokedAt,
    ) ?? null

  return {
    section,
    course,
    lecturer,
    classroom,
    enrolledCount: counts.enrolled,
    pendingCount: counts.pending,
    rejectedCount: counts.rejected,
    withdrawnCount: counts.withdrawn,
    attendanceRate: sectionAttendanceRate(db, section.id),
    totalSessions: sessionCount,
    sessionsAttended: sessionCount > 0 ? attendedByPresent : 0,
    nextClassAt: nextClassAt(section),
    invitation,
  }
}

export function classViewsForLecturer(db: Database, lecturerId: string): ClassView[] {
  return sectionsForLecturer(db, lecturerId)
    .map((s) => classView(db, s))
    .filter((v): v is ClassView => v !== null)
}

/** All class sections across the platform (administrator view). */
export function allClassViews(db: Database): ClassView[] {
  return db.sections
    .filter((s) => !s.isArchived)
    .map((s) => classView(db, s))
    .filter((v): v is ClassView => v !== null)
}

/** Classes a student is enrolled in, plus their pending requests. */
export function studentClassViews(
  db: Database,
  studentId: string,
): StudentClassView[] {
  return db.enrolments
    .filter((e) => e.studentId === studentId && e.status !== 'rejected')
    .map((e) => {
      const section = sectionById(db, e.courseSectionId)
      if (!section) return null
      const course = courseById(db, section.courseId)
      const lecturer = db.lecturers.find((l) => l.id === section.lecturerId)
      const classroom = db.classrooms.find((c) => c.id === section.classroomId)
      if (!course || !lecturer || !classroom) return null

      const sessions = db.sessions.filter((s) => s.courseSectionId === section.id)
      const attended = db.records.filter(
        (r) =>
          r.studentId === studentId &&
          r.status === 'present' &&
          sessions.some((s) => s.id === r.session_id),
      ).length

      return {
        section,
        course,
        lecturer,
        classroom,
        enrolment: e,
        attendanceRate: percent(attended, sessions.length),
        totalSessions: sessions.length,
        attended,
        missed: Math.max(0, sessions.length - attended),
      }
    })
    .filter((v): v is StudentClassView => v !== null)
}

/** Roster rows for one class, joined with student details. */
export function rosterForSection(db: Database, sectionId: string) {
  return db.enrolments
    .filter((e) => e.courseSectionId === sectionId)
    .map((e) => {
      const student = db.students.find((s) => s.id === e.studentId)
      if (!student) return null
      const sessions = db.sessions.filter((s) => s.courseSectionId === sectionId)
      const attended = db.records.filter(
        (r) =>
          r.studentId === student.id &&
          r.status === 'present' &&
          sessions.some((s) => s.id === r.session_id),
      ).length
      return {
        enrolment: e,
        student,
        sessionCount: sessions.length,
        attended,
        rate: percent(attended, sessions.length),
      }
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
}

/* ------------------------------------------------------------------ */
/* Mutators — lecturer-owned class management                          */
/* ------------------------------------------------------------------ */

/**
 * Everything a lecturer can set when adding or changing one of their
 * classes. The class is always owned by the signed-in lecturer — a
 * lecturer can never reassign a section to somebody else.
 *
 * Course handling: pick an existing course, or create a brand-new one
 * inline (code + title + credit hours). There is no limit on how many
 * classes a lecturer adds.
 */
export interface LecturerClassInput {
  courseMode: 'existing' | 'new'
  /** Used when courseMode is 'existing'. */
  courseId: string
  /** Used when courseMode is 'new'. */
  newCourse: { code: string; title: string; creditHours: number }
  name: string
  classroomId: string
  capacity: number
  schedule: ClassSchedule[]
  requiresApproval: boolean
}

function validateClassInput(input: LecturerClassInput): void {
  if (!input.name.trim()) throw new ServiceError('Section name is required.')
  if (!input.classroomId) throw new ServiceError('Select a classroom.')
  if (input.capacity < 1) throw new ServiceError('Capacity must be at least 1.')
  if (input.schedule.some((s) => !s.startTime || !s.endTime)) {
    throw new ServiceError('Every timetable slot needs a start and end time.')
  }
}

function resolveCourseId(
  draft: Database,
  input: LecturerClassInput,
  lecturerId: string,
  actor: Actor,
): string {
  if (input.courseMode === 'new') {
    if (!input.newCourse.code.trim() || !input.newCourse.title.trim()) {
      throw new ServiceError('Enter a course code and title for the new course.')
    }
    const course = createCourse(
      draft,
      {
        code: input.newCourse.code,
        title: input.newCourse.title,
        creditHours: input.newCourse.creditHours,
        leadLecturerId: lecturerId,
      },
      actor,
    )
    return course.id
  }
  if (!input.courseId) throw new ServiceError('Choose a course, or create a new one.')
  if (!draft.courses.some((c) => c.id === input.courseId)) {
    throw new ServiceError('That course no longer exists.')
  }
  return input.courseId
}

function sectionPayload(input: LecturerClassInput, lecturerId: string) {
  return {
    name: input.name,
    lecturerId,
    classroomId: input.classroomId,
    capacity: input.capacity,
    schedule: input.schedule,
    requiresApproval: input.requiresApproval,
  }
}

/** A lecturer adds one of their own classes — as many as they teach. */
export function createLecturerClass(
  draft: Database,
  input: LecturerClassInput,
  lecturerId: string,
  actor: Actor,
): CourseSection {
  if (!draft.lecturers.some((l) => l.id === lecturerId)) {
    throw new ServiceError('Your lecturer profile could not be found.')
  }
  validateClassInput(input)
  const courseId = resolveCourseId(draft, input, lecturerId, actor)
  return createSection(draft, { courseId, ...sectionPayload(input, lecturerId) }, actor)
}

/** A lecturer changes one of their own classes — ownership is enforced here. */
export function updateLecturerClass(
  draft: Database,
  sectionId: string,
  input: LecturerClassInput,
  lecturerId: string,
  actor: Actor,
): CourseSection {
  const section = draft.sections.find((s) => s.id === sectionId)
  if (!section) throw new ServiceError('Class not found.')
  if (section.lecturerId !== lecturerId) {
    throw new ServiceError('You can only change your own classes.')
  }
  validateClassInput(input)
  const courseId = resolveCourseId(draft, input, lecturerId, actor)
  return updateSection(draft, sectionId, { courseId, ...sectionPayload(input, lecturerId) }, actor)
}

/**
 * Archive or restore a class. Archived classes leave the lecturer's list
 * and stop accepting enrolments, but every session and attendance record
 * stays intact (same behaviour as the admin archive).
 */
export function setLecturerClassArchived(
  draft: Database,
  sectionId: string,
  archived: boolean,
  lecturerId: string,
  actor: Actor,
): CourseSection {
  const section = draft.sections.find((s) => s.id === sectionId)
  if (!section) throw new ServiceError('Class not found.')
  if (section.lecturerId !== lecturerId) {
    throw new ServiceError('You can only change your own classes.')
  }
  return updateSection(draft, sectionId, { isArchived: archived }, actor)
}
