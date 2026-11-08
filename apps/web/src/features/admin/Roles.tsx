import { useMemo, useState } from 'react'
import {
  Check,
  KeyRound,
  Minus,
  RefreshCw,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { DataTable, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { StatCard, Avatar, EmptyState } from '@/components/ui/Feedback'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { setUserStatus } from '@/services/admin'
import type { Actor } from '@/services/core'
import { can, permissionsFor, type Permission } from '@/store/permissions'
import { formatDate, formatRelative } from '@/lib/format'
import type { Role, User } from '@/store/types'

const ROLES: Role[] = ['super_admin', 'admin', 'lecturer', 'student']

const ROLE_LABEL: Record<Role, string> = {
  super_admin: 'Super admin',
  admin: 'Administrator',
  lecturer: 'Lecturer',
  student: 'Student',
}

const ROLE_HINT: Record<Role, string> = {
  super_admin: 'Full access, including all lecturer and student areas',
  admin: 'Platform administration without teaching permissions',
  lecturer: 'Own class sections only',
  student: 'Own enrolments and attendance only',
}

const PERMISSION_LABEL: Record<Permission, string> = {
  'lecturer.dashboard': 'Open the lecturer dashboard',
  'lecturer.classes.view': 'View own classes',
  'lecturer.classes.edit': 'Edit own class details',
  'lecturer.invitations.manage': 'Create and rotate enrolment links',
  'lecturer.enrolments.approve': 'Approve or reject enrolment requests',
  'lecturer.roster.manage': 'Manage the class roster',
  'lecturer.sessions.start': 'Start an attendance session',
  'lecturer.sessions.control': 'Pause, resume and end sessions',
  'lecturer.reports.view': 'View reports and exports',
  'student.dashboard': 'Open the student dashboard',
  'student.enrol.request': 'Request enrolment in a class',
  'student.attendance.mark': 'Check in to a session',
  'admin.dashboard': 'Open the admin dashboard',
  'admin.students': 'Manage student records and PINs',
  'admin.lecturers': 'Manage lecturer accounts',
  'admin.courses': 'Manage the course catalogue',
  'admin.sections': 'Create and edit class sections',
  'admin.classrooms': 'Manage classrooms',
  'admin.devices': 'Register and control beacons',
  'admin.enrolments': 'Decide enrolment requests platform-wide',
  'admin.years': 'Manage academic years and semesters',
  'admin.settings': 'Change system settings',
  'admin.roles': 'View roles and account status',
  'admin.audit': 'Read the audit log',
  'admin.biometrics': 'Manage facial verification policy',
}

interface MatrixRow {
  id: string
  permission: Permission
  group: string
}

interface AccountRow {
  user: User
  profileName: string
  profileRef: string
  classes: number
}

function groupOf(permission: Permission): string {
  if (permission.startsWith('lecturer.')) return 'Lecturer scope'
  if (permission.startsWith('student.')) return 'Student scope'
  return 'Administrator scope'
}

export default function Roles() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()
  const [query, setQuery] = useState('')

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  /* ---------------- Permission matrix ---------------- */

  const matrix = useMemo<MatrixRow[]>(() => {
    const all = new Set<Permission>()
    ROLES.forEach((role) => permissionsFor(role).forEach((p) => all.add(p)))
    return [...all]
      .map((permission) => ({ id: permission, permission, group: groupOf(permission) }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.permission.localeCompare(b.permission))
  }, [])

  const grouped = useMemo(() => {
    const map = new Map<string, MatrixRow[]>()
    matrix.forEach((row) => {
      const list = map.get(row.group) ?? []
      list.push(row)
      map.set(row.group, list)
    })
    return [...map.entries()]
  }, [matrix])

  /* ---------------- Accounts ---------------- */

  const accounts = useMemo<AccountRow[]>(
    () =>
      db.users
        .map((user) => {
          const student = db.students.find((s) => s.userId === user.id)
          const lecturer = db.lecturers.find((l) => l.userId === user.id)
          return {
            user,
            profileName: student?.fullName ?? lecturer?.fullName ?? user.displayName,
            profileRef: student?.universityId ?? lecturer?.staffId ?? '—',
            classes: lecturer
              ? db.sections.filter((s) => s.lecturerId === lecturer.id && !s.isArchived).length
              : student
                ? db.enrolments.filter(
                    (e) => e.studentId === student.id && e.status === 'enrolled',
                  ).length
                : 0,
          }
        })
        .sort((a, b) => a.profileName.localeCompare(b.profileName)),
    [db],
  )

  const filteredAccounts = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((r) =>
      `${r.profileName} ${r.user.email} ${ROLE_LABEL[r.user.role]} ${r.profileRef}`
        .toLowerCase()
        .includes(q),
    )
  }, [accounts, query])

  const stats = {
    total: db.users.length,
    active: db.users.filter((u) => u.status === 'active').length,
    suspended: db.users.filter((u) => u.status === 'suspended').length,
    permissions: matrix.length,
  }

  function changeStatus(user: User, status: User['status']) {
    if (user.id === session?.userId) {
      return toast.error('Not allowed', 'You cannot change the status of your own account.')
    }
    const verb = status === 'active' ? 'reactivate' : status === 'suspended' ? 'suspend' : 'deactivate'
    if (!window.confirm(`${verb[0].toUpperCase()}${verb.slice(1)} ${user.email}?`)) return
    try {
      void update((d) => setUserStatus(d, user.id, status, actor))
      toast.success('Account updated', `${user.email} is now ${status}.`)
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  /* ---------------- Matrix table ---------------- */

  const matrixColumns: Column<MatrixRow>[] = [
    {
      key: 'permission',
      header: 'Capability',
      sortValue: (r) => r.permission,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{PERMISSION_LABEL[r.permission]}</p>
          <p className="truncate font-mono text-[11px] text-muted">{r.permission}</p>
        </div>
      ),
    },
    ...ROLES.map<Column<MatrixRow>>((role) => ({
      key: role,
      header: ROLE_LABEL[role],
      align: 'center' as const,
      sortValue: (r) => (can(role, r.permission) ? 1 : 0),
      render: (r) =>
        can(role, r.permission) ? (
          <span className="inline-flex items-center gap-1 text-success" title="Granted">
            <Check className="size-4" aria-label="granted" />
          </span>
        ) : (
          <span className="inline-flex items-center text-muted/60" title="Not granted">
            <Minus className="size-4" aria-label="not granted" />
          </span>
        ),
    })),
  ]

  const accountColumns: Column<AccountRow>[] = [
    {
      key: 'account',
      header: 'Account',
      sortValue: (r) => r.profileName,
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.profileName} className="size-9 text-xs" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.profileName}</p>
            <p className="truncate text-xs text-muted">{r.user.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      sortValue: (r) => r.user.role,
      render: (r) => (
        <Badge tone={r.user.role === 'student' ? 'neutral' : 'brand'}>{ROLE_LABEL[r.user.role]}</Badge>
      ),
    },
    {
      key: 'ref',
      header: 'Reference',
      hideOnMobile: true,
      sortValue: (r) => r.profileRef,
      render: (r) => <span className="tabular text-muted">{r.profileRef}</span>,
    },
    {
      key: 'classes',
      header: 'Linked records',
      align: 'right',
      hideOnMobile: true,
      sortValue: (r) => r.classes,
      render: (r) => <span className="tabular text-ink">{r.classes}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.user.status,
      render: (r) => <StatusBadge status={r.user.status} />,
    },
    {
      key: 'seen',
      header: 'Last sign-in',
      hideOnMobile: true,
      sortValue: (r) => r.user.lastLoginAt ?? '',
      render: (r) => (
        <span className="text-xs text-muted">
          {r.user.lastLoginAt ? formatRelative(r.user.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <span className="flex justify-end gap-1.5">
          {r.user.status !== 'active' ? (
            <Button size="sm" variant="success" onClick={() => changeStatus(r.user, 'active')} icon={<RefreshCw className="size-4" />}>
              Reactivate
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={() => changeStatus(r.user, 'suspended')}>
              Suspend
            </Button>
          )}
          {r.user.status !== 'inactive' && r.user.status !== 'active' && (
            <Button size="sm" variant="outline" onClick={() => changeStatus(r.user, 'active')}>
              Activate
            </Button>
          )}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.total} accounts</Badge>
          <Badge tone="success">{stats.active} active</Badge>
          {stats.suspended > 0 && <Badge tone="danger">{stats.suspended} suspended</Badge>}
          <DemoBadge />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Accounts" value={stats.total} icon={<Users className="size-5" />} tone="brand" />
        <StatCard label="Active" value={stats.active} icon={<KeyRound className="size-5" />} tone="success" />
        <StatCard label="Suspended" value={stats.suspended} icon={<UserCog className="size-5" />} tone={stats.suspended ? 'warning' : 'default'} />
        <StatCard label="Permissions" value={stats.permissions} icon={<ShieldCheck className="size-5" />} hint="Across 4 roles" />
      </div>

      {/* Role descriptions */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {ROLES.map((role) => (
          <div key={role} className="rounded-xl border border-line bg-paper p-4">
            <p className="flex items-center justify-between gap-2 font-display text-sm font-bold text-ink">
              {ROLE_LABEL[role]}
              <span className="tabular text-xs font-semibold text-muted">
                {db.users.filter((u) => u.role === role).length}
              </span>
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{ROLE_HINT[role]}</p>
          </div>
        ))}
      </div>

      {/* Matrix */}
      <Card>
        <CardHeader
          title="Permission matrix"
          description="Read-only — roles are fixed in code; the API must enforce the same matrix"
          actions={<ShieldCheck className="size-5 text-brand" aria-hidden="true" />}
        />
        <div className="space-y-5 p-1">
          {grouped.map(([group, rows]) => (
            <div key={group}>
              <p className="px-4 pt-3 text-[11px] font-bold uppercase tracking-[0.14em] text-brand">
                {group}
              </p>
              <DataTable
                columns={matrixColumns}
                rows={rows}
                getRowId={(r) => r.id}
                caption={group}
              />
            </div>
          ))}
        </div>
        <div className="border-t border-line px-5 py-3.5 text-xs leading-relaxed text-muted">
          Roles are deliberately not reassignable here: student accounts are linked to a student
          record and lecturer accounts to a staff record, so changing a role would break that
          link. Create the right account type instead.
        </div>
      </Card>

      {/* Accounts */}
      <Card>
        <CardHeader
          title="Account status"
          description="Activate, suspend or deactivate sign-in without touching history"
          actions={
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search accounts…"
              aria-label="Search accounts"
              className="h-10 w-56 rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            />
          }
        />
        <DataTable
          columns={accountColumns}
          rows={filteredAccounts}
          getRowId={(r) => r.user.id}
          caption="Sign-in accounts"
          empty={
            <EmptyState
              icon={<Users className="size-7" />}
              title="No accounts match that search"
              description="Try an email address, a name or a role."
              action={
                <Button variant="outline" onClick={() => setQuery('')}>
                  Clear search
                </Button>
              }
            />
          }
        />
        <div className="border-t border-line px-5 py-3.5 text-xs leading-relaxed text-muted">
          Suspending blocks sign-in and check-in immediately and is recorded in the audit log as{' '}
          <code className="rounded bg-cream px-1 py-0.5">user.status</code>. Nothing is deleted —
          enrolments, sessions and attendance records stay intact. Last change shown relative to
          now; accounts created {formatDate(db.users[0]?.createdAt)}.
        </div>
      </Card>

      <CardBody className="rounded-xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm leading-relaxed text-warning">
        <strong className="font-semibold">Client-side only:</strong> this matrix controls what the
        interface renders and what the service layer accepts in this preview. Hiding a button is
        never authorisation — every check must be repeated by the API.
      </CardBody>
    </div>
  )
}
