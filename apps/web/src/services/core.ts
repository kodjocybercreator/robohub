import { uid } from '@/store/db'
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
  if (draft.audit.length > 500) draft.audit.length = 500
}

/** Create an in-app notification for a user or an entire role. */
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
  const row: AppNotification = {
    id: uid('ntf'),
    read: false,
    createdAt: new Date().toISOString(),
    ...input,
  }
  draft.notifications.unshift(row)
  if (draft.notifications.length > 300) draft.notifications.length = 300
}
