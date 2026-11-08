import type { AppNotification, Database, Role } from '@/store/types'

/** Notifications addressed to a signed-in user (or to their whole role). */
export function notificationsFor(
  db: Database,
  userId: string,
  role: Role,
): AppNotification[] {
  return db.notifications
    .filter((n) => n.userId === userId || n.userId === `role:${role}`)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function unreadCount(db: Database, userId: string, role: Role): number {
  return notificationsFor(db, userId, role).filter((n) => !n.read).length
}

export function markRead(draft: Database, id: string): void {
  const row = draft.notifications.find((n) => n.id === id)
  if (row) row.read = true
}

export function markAllRead(draft: Database, userId: string, role: Role): void {
  draft.notifications.forEach((n) => {
    if (n.userId === userId || n.userId === `role:${role}`) n.read = true
  })
}

export function clearRead(draft: Database, userId: string, role: Role): void {
  draft.notifications = draft.notifications.filter(
    (n) => !(n.read && (n.userId === userId || n.userId === `role:${role}`)),
  )
}

/** Tone mapping so icons never rely on colour alone. */
export function notificationTone(
  type: AppNotification['type'],
): 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'neutral' {
  switch (type) {
    case 'attendance_confirmed':
    case 'enrolment_approved':
      return 'success'
    case 'attendance_failed':
    case 'beacon_offline':
      return 'danger'
    case 'enrolment_requested':
      return 'warning'
    case 'session_started':
    case 'session_ended':
      return 'brand'
    default:
      return 'info'
  }
}
