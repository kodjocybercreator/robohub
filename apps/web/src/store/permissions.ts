import type { Role } from './types'

/**
 * Permission matrix.
 *
 * NOTE: while the backend is deferred this is enforced in the client service
 * layer only. The Express API must re-enforce every one of these checks —
 * hiding a button is never authorisation. See docs/BACKEND-DEFERRAL.md.
 */
export type Permission =
  /* Lecturer scope — always limited to their own class sections */
  | 'lecturer.dashboard'
  | 'lecturer.classes.view'
  | 'lecturer.classes.edit'
  | 'lecturer.invitations.manage'
  | 'lecturer.enrolments.approve'
  | 'lecturer.roster.manage'
  | 'lecturer.sessions.start'
  | 'lecturer.sessions.control'
  | 'lecturer.reports.view'
  /* Student scope */
  | 'student.dashboard'
  | 'student.enrol.request'
  | 'student.attendance.mark'
  /* Administrator scope */
  | 'admin.dashboard'
  | 'admin.students'
  | 'admin.lecturers'
  | 'admin.courses'
  | 'admin.sections'
  | 'admin.classrooms'
  | 'admin.devices'
  | 'admin.enrolments'
  | 'admin.years'
  | 'admin.settings'
  | 'admin.roles'
  | 'admin.audit'
  | 'admin.biometrics'

const matrix: Record<Role, Permission[]> = {
  super_admin: [
    'lecturer.dashboard', 'lecturer.classes.view', 'lecturer.classes.edit',
    'lecturer.invitations.manage', 'lecturer.enrolments.approve', 'lecturer.roster.manage',
    'lecturer.sessions.start', 'lecturer.sessions.control', 'lecturer.reports.view',
    'student.dashboard', 'student.enrol.request', 'student.attendance.mark',
    'admin.dashboard', 'admin.students', 'admin.lecturers', 'admin.courses',
    'admin.sections', 'admin.classrooms', 'admin.devices', 'admin.enrolments',
    'admin.years', 'admin.settings', 'admin.roles', 'admin.audit',
    'admin.biometrics',
  ],
  admin: [
    'admin.dashboard', 'admin.students', 'admin.lecturers', 'admin.courses',
    'admin.sections', 'admin.classrooms', 'admin.devices', 'admin.enrolments',
    'admin.years', 'admin.settings', 'admin.roles', 'admin.audit',
    'admin.biometrics',
    'lecturer.reports.view',
  ],
  lecturer: [
    'lecturer.dashboard', 'lecturer.classes.view', 'lecturer.classes.edit',
    'lecturer.invitations.manage', 'lecturer.enrolments.approve', 'lecturer.roster.manage',
    'lecturer.sessions.start', 'lecturer.sessions.control', 'lecturer.reports.view',
  ],
  student: ['student.dashboard', 'student.enrol.request', 'student.attendance.mark'],
}

export function can(role: Role | undefined, permission: Permission): boolean {
  if (!role) return false
  return matrix[role].includes(permission)
}

/** All permissions for a role — useful for the admin roles screen. */
export function permissionsFor(role: Role): Permission[] {
  return [...matrix[role]]
}
