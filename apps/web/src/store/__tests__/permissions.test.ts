import { describe, expect, it } from 'vitest'
import { can, permissionsFor } from '@/store/permissions'

/**
 * The permission matrix is the product's authorisation contract. The API must
 * mirror it exactly (docs/BACKEND-DEFERRAL.md), so its shape is asserted here.
 */
describe('permission matrix', () => {
  it('never grants an unknown role anything', () => {
    expect(can(undefined, 'student.dashboard')).toBe(false)
  })

  it('keeps student scope out of administrative capabilities', () => {
    expect(can('student', 'student.attendance.mark')).toBe(true)
    expect(can('student', 'admin.students')).toBe(false)
    expect(can('student', 'admin.biometrics')).toBe(false)
    expect(can('student', 'lecturer.sessions.start')).toBe(false)
  })

  it('gives lecturers classroom powers but not platform administration', () => {
    expect(can('lecturer', 'lecturer.sessions.control')).toBe(true)
    expect(can('lecturer', 'lecturer.classes.edit')).toBe(true)
    expect(can('lecturer', 'admin.roles')).toBe(false)
    expect(can('lecturer', 'admin.enrolments')).toBe(false)
  })

  it('lets administrators run the biometrics policy but not teach', () => {
    expect(can('admin', 'admin.biometrics')).toBe(true)
    expect(can('admin', 'admin.audit')).toBe(true)
    expect(can('admin', 'lecturer.sessions.start')).toBe(false)
  })

  it('gives the super admin everything every other role has', () => {
    const superAdmin = new Set(permissionsFor('super_admin'))
    for (const role of ['admin', 'lecturer', 'student'] as const) {
      for (const permission of permissionsFor(role)) {
        expect(superAdmin.has(permission)).toBe(true)
      }
    }
  })
})
