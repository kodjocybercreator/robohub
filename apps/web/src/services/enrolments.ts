import { secureToken, uid } from '@/store/db'
import type { ClassEnrolment, Database, EnrolmentInvitation, EnrolmentStatus } from '@/store/types'
import { logAudit, notify, ServiceError, type Actor } from './core'

/* ------------------------------------------------------------------ */
/* Invitation links — one secure link per class                        */
/* ------------------------------------------------------------------ */

function activeInvitationFor(draft: Database, sectionId: string) {
  return draft.invitations.find(
    (i) => i.courseSectionId === sectionId && i.isActive && !i.revokedAt,
  )
}

export function generateInvitation(
  draft: Database,
  sectionId: string,
  actor: Actor,
  deadlineDays = 30,
): EnrolmentInvitation {
  const section = draft.sections.find((s) => s.id === sectionId)
  if (!section) throw new ServiceError('Class not found.')

  const existing = activeInvitationFor(draft, sectionId)
  if (existing) {
    throw new ServiceError('This class already has an active enrolment link.')
  }

  const now = new Date()
  const expires = new Date(now.getTime() + deadlineDays * 86_400_000)

  const invitation: EnrolmentInvitation = {
    id: uid('inv'),
    courseSectionId: sectionId,
    lecturerId: section.lecturerId,
    academicYearId: section.academicYearId,
    semesterId: section.semesterId,
    // 48 random bytes rendered as hex — not guessable or enumerable.
    token: secureToken(48),
    enrolmentDeadline: expires.toISOString(),
    isActive: true,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    viewCount: 0,
  }

  draft.invitations.push(invitation)
  logAudit(draft, {
    ...actor,
    action: 'invitation.generate',
    entity: 'enrolment_invitation',
    entityId: invitation.id,
    detail: `Generated enrolment link for ${section.name}`,
  })

  return invitation
}

/** Invalidate the current link and mint a replacement. */
export function replaceInvitation(
  draft: Database,
  sectionId: string,
  actor: Actor,
  deadlineDays = 30,
): EnrolmentInvitation {
  const current = activeInvitationFor(draft, sectionId)
  if (current) revokeInvitation(draft, current.id, actor, 'Replaced with a new link')
  return generateInvitation(draft, sectionId, actor, deadlineDays)
}

export function revokeInvitation(
  draft: Database,
  invitationId: string,
  actor: Actor,
  reason = 'Enrolment closed',
): void {
  const invitation = draft.invitations.find((i) => i.id === invitationId)
  if (!invitation) throw new ServiceError('Enrolment link not found.')
  if (invitation.revokedAt) throw new ServiceError('This link is already revoked.')

  invitation.revokedAt = new Date().toISOString()
  invitation.isActive = false

  logAudit(draft, {
    ...actor,
    action: 'invitation.revoke',
    entity: 'enrolment_invitation',
    entityId: invitationId,
    detail: `${reason}`,
  })
}

/** Extend or shorten the enrolment deadline on an active link. */
export function setEnrolmentDeadline(
  draft: Database,
  invitationId: string,
  deadline: string,
  actor: Actor,
): void {
  const invitation = draft.invitations.find((i) => i.id === invitationId)
  if (!invitation) throw new ServiceError('Enrolment link not found.')
  if (invitation.revokedAt) throw new ServiceError('This link has been revoked.')

  invitation.enrolmentDeadline = deadline
  logAudit(draft, {
    ...actor,
    action: 'invitation.deadline',
    entity: 'enrolment_invitation',
    entityId: invitationId,
    detail: `Deadline set to ${new Date(deadline).toLocaleDateString('en-GB')}`,
  })
}

/** Resolve a token to its class without exposing any student data. */
export function resolveInvitation(
  db: Database,
  token: string,
): { invitation: EnrolmentInvitation; sectionId: string } {
  const invitation = db.invitations.find((i) => i.token === token)
  if (!invitation) throw new ServiceError('This enrolment link is not valid.')
  if (invitation.revokedAt) throw new ServiceError('This enrolment link has been revoked.')
  if (!invitation.isActive) throw new ServiceError('Enrolment is closed for this class.')
  if (new Date(invitation.expiresAt).getTime() < Date.now()) {
    throw new ServiceError('This enrolment link has expired.')
  }
  return { invitation, sectionId: invitation.courseSectionId }
}

/* ------------------------------------------------------------------ */
/* Student enrolment                                                   */
/* ------------------------------------------------------------------ */

export interface EnrolResult {
  enrolment: ClassEnrolment
  status: EnrolmentStatus
  message: string
}

/**
 * Enrol a student into the class bound to an invitation token.
 *
 * Enforces: valid token, active student, and one enrolment per student per
 * class (a database-level unique constraint when the backend arrives).
 */
export function enrolStudent(
  draft: Database,
  token: string,
  studentId: string,
  actor: Actor,
): EnrolResult {
  const { invitation, sectionId } = resolveInvitation(draft, token)

  const section = draft.sections.find((s) => s.id === sectionId)
  if (!section) throw new ServiceError('Class not found.')

  const student = draft.students.find((s) => s.id === studentId)
  if (!student || student.status !== 'active') {
    throw new ServiceError('We could not verify that student record.')
  }

  const existing = draft.enrolments.find(
    (e) => e.courseSectionId === sectionId && e.studentId === studentId,
  )
  if (existing) {
    if (existing.status === 'withdrawn') {
      throw new ServiceError(
        'Your enrolment in this class was withdrawn. Speak to your lecturer.',
      )
    }
    if (existing.status === 'rejected') {
      throw new ServiceError('A previous request for this class was rejected.')
    }
    throw new ServiceError('You are already enrolled in this class.')
  }

  const deadline = new Date(invitation.enrolmentDeadline).getTime()
  if (deadline < Date.now()) {
    throw new ServiceError('The enrolment deadline for this class has passed.')
  }

  const requiresApproval =
    section.requiresApproval || draft.settings.requiresEnrolmentApproval

  const status: EnrolmentStatus = requiresApproval ? 'pending' : 'enrolled'
  const now = new Date().toISOString()

  const enrolment: ClassEnrolment = {
    id: uid('enr'),
    courseSectionId: sectionId,
    studentId,
    status,
    source: 'invitation',
    requestedAt: now,
    decidedAt: status === 'enrolled' ? now : undefined,
    decidedById: status === 'enrolled' ? undefined : undefined,
  }

  draft.enrolments.push(enrolment)
  invitation.viewCount += 1

  logAudit(draft, {
    ...actor,
    action: 'enrolment.request',
    entity: 'class_enrolment',
    entityId: enrolment.id,
    detail: `${student.universityId} → ${section.name}${requiresApproval ? ' (pending approval)' : ''}`,
  })

  if (requiresApproval) {
    notify(draft, {
      userId: section.lecturerId,
      role: 'lecturer',
      type: 'enrolment_requested',
      title: 'New enrolment request',
      body: `${student.fullName} requested to join ${section.name}.`,
      href: '/lecturer/enrolments',
    })
    notify(draft, {
      userId: student.userId ?? student.id,
      role: 'student',
      type: 'enrolment_requested',
      title: 'Enrolment submitted',
      body: `Your request to join ${section.name} is awaiting approval.`,
      href: '/student/classes',
    })
    return {
      enrolment,
      status,
      message: 'Request submitted. Your lecturer will review it shortly.',
    }
  }

  notify(draft, {
    userId: student.userId ?? student.id,
    role: 'student',
    type: 'enrolment_approved',
    title: 'Enrolled in class',
    body: `You now have access to attendance sessions for ${section.name}.`,
    href: '/student/classes',
  })

  return {
    enrolment,
    status,
    message: 'You are enrolled. The class now appears in My Classes.',
  }
}

/* ------------------------------------------------------------------ */
/* Enrolment decisions                                                 */
/* ------------------------------------------------------------------ */

export function decideEnrolment(
  draft: Database,
  enrolmentId: string,
  status: Extract<EnrolmentStatus, 'enrolled' | 'rejected' | 'suspended' | 'withdrawn'>,
  actor: Actor,
  note?: string,
): ClassEnrolment {
  const enrolment = draft.enrolments.find((e) => e.id === enrolmentId)
  if (!enrolment) throw new ServiceError('Enrolment record not found.')
  if (enrolment.status === 'enrolled' && status === 'enrolled') {
    throw new ServiceError('This student is already enrolled.')
  }

  const section = draft.sections.find((s) => s.id === enrolment.courseSectionId)
  const student = draft.students.find((s) => s.id === enrolment.studentId)
  if (!section || !student) throw new ServiceError('Record could not be resolved.')

  enrolment.status = status
  enrolment.decidedAt = new Date().toISOString()
  enrolment.decidedById = actor.id
  enrolment.note = note

  logAudit(draft, {
    ...actor,
    action: `enrolment.${status}`,
    entity: 'class_enrolment',
    entityId: enrolmentId,
    detail: `${student.fullName} → ${section.name}${note ? ` — ${note}` : ''}`,
  })

  notify(draft, {
    userId: student.userId ?? student.id,
    role: 'student',
    type: status === 'enrolled' ? 'enrolment_approved' : 'enrolment_rejected',
    title:
      status === 'enrolled'
        ? 'Enrolment approved'
        : status === 'withdrawn'
          ? 'Enrolment withdrawn'
          : status === 'suspended'
            ? 'Enrolment suspended'
            : 'Enrolment not approved',
    body: `Your status for ${section.name} is now ${status.toUpperCase()}.`,
    href: '/student/classes',
  })

  return enrolment
}
