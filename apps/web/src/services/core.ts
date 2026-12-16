import { uid } from '@/store/db'

/** Maximum audit rows retained in the local demo store. */
export const AUDIT_LIMIT = 5000
import type {
  AppNotification,
  AuditLogEntry,
  Database,
  NotificationType,
  Role,
} from '@/store/types'

/** User-facing service failure. Message is safe to display verbatim. */
export class ServiceError extends Error {
  readonly code: string

  constructor(message: string, code = 'error') {
    super(message)
    this.name = 'ServiceError'
    this.code = code
  }
}

/** Standard audit context derived from the signed-in session. */
export interface Actor {
  id: string
  role: Role
  name: string
}

/** Who did it — either the session actor or pre-mapped audit fields. */
type AuditActor = Actor | { actorId: string; actorRole: Role; actorName: string }

function actorFields(input: AuditActor): {
  actorId: string
  actorRole: Role
  actorName: string
} {
  if ('id' in input) {
    return { actorId: input.id, actorRole: input.role, actorName: input.name }
  }
  return { actorId: input.actorId, actorRole: input.actorRole, actorName: input.actorName }
}

/** Record a significant action in the audit trail. */
export function logAudit(
  draft: Database,
  entry: AuditActor & {
    action: string
    entity: string
    entityId: string
    detail: string,
  },
): void {
  const row: AuditLogEntry = {
    id: uid('aud'),
    createdAt: new Date().toISOString(),
    ...actorFields(entry),
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId,
    detail: entry.detail,
  }
  draft.audit.unshift(row)
  /*
   * The audit trail is the evidence that biometric decisions, credential
   * changes and enrolment approvals happened. It is bounded only to keep
   * localStorage from filling up — high enough that a review session never
   * silently loses entries, and the cap is documented in
   * docs/BACKEND-DEFERRAL.md (the API replaces it with an append-only table).
   */
  if (draft.audit.length > AUDIT_LIMIT) draft.audit.length = AUDIT_LIMIT
}

/** The id a role signs in with, as `AuthProvider` / `auth/student-login` resolve it. */
export function accountIdFor(draft: Database, studentId: string): string {
  return draft.students.find((student) => student.id === studentId)?.userId ?? studentId
}

/**
 * Create an in-app notification for a user or an entire role.
 *
 * A student who has not activated an account has no `users` row, so a
 * notification addressed to the roster id would be stored where no screen can
 * read it (a signed-in student is resolved through their `users` row). It is
 * skipped instead of written: the audit trail still records what happened.
 */
export function notify(
  draft: Database,
  input: {
    userId: string
    role: Role
    type: NotificationType
    title: string
    body: string
    href?: string
  },
): void {
  if (input.role === 'student' && !draft.users.some((user) => user.id === input.userId)) return

  const row: AppNotification = {
    id: uid('ntf'),
    read: false,
    createdAt: new Date().toISOString(),
    ...input,
  }
  draft.notifications.unshift(row)
  if (draft.notifications.length > 500) draft.notifications.length = 500
}
