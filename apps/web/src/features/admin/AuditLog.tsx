import { useMemo, useState } from 'react'
import {
  Download,
  ScrollText,
  ShieldCheck,
  UserCog,
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { downloadCsv } from '@/lib/export'
import { formatDateTime, formatRelative } from '@/lib/format'
import type { AuditLogEntry } from '@/store/types'

const PAGE_SIZE = 15

function groupOf(action: string): string {
  if (action.startsWith('attendance') || action.startsWith('session')) return 'Attendance'
  if (action.startsWith('enrolment') || action.startsWith('invitation')) return 'Enrolment'
  if (action.startsWith('user') || action.startsWith('student') || action.startsWith('lecturer') || action.startsWith('auth'))
    return 'Accounts'
  if (action.startsWith('face') || action.startsWith('biometric')) return 'Biometrics'
  if (action.startsWith('settings') || action.startsWith('year') || action.startsWith('semester'))
    return 'Configuration'
  if (action.startsWith('beacon') || action.startsWith('classroom') || action.startsWith('section') || action.startsWith('course'))
    return 'Academic & devices'
  return 'Other'
}

export default function AuditLog() {
  const { db } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [page, setPage] = useState(0)

  const rows = useMemo(() => [...db.audit], [db.audit])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((entry) => {
      if (group !== 'all' && groupOf(entry.action) !== group) return false
      if (!q) return true
      return `${entry.action} ${entry.entity} ${entry.entityId} ${entry.detail} ${entry.actorName}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, group])

  const stats = useMemo(
    () => ({
      total: db.audit.length,
      today: db.audit.filter(
        (e) => new Date(e.createdAt).toDateString() === new Date().toDateString(),
      ).length,
      actors: new Set(db.audit.map((e) => e.actorId)).size,
      attendance: db.audit.filter((e) => groupOf(e.action) === 'Attendance').length,
    }),
    [db.audit],
  )

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  function exportCsv() {
    if (filtered.length === 0) return toast.info('Nothing to export')
    downloadCsv(
      'robohub-audit-log',
      ['Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'Entity ID', 'Detail', 'Group'],
      filtered.map((e) => [
        formatDateTime(e.createdAt),
        e.actorName,
        e.actorRole,
        e.action,
        e.entity,
        e.entityId,
        e.detail,
        groupOf(e.action),
      ]),
    )
    toast.success('CSV downloaded', `${filtered.length} audit entries exported.`)
  }

  const columns: Column<AuditLogEntry>[] = [
    {
      key: 'when',
      header: 'When',
      sortValue: (r) => r.createdAt,
      render: (r) => (
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{formatDateTime(r.createdAt)}</p>
          <p className="text-xs text-muted">{formatRelative(r.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      sortValue: (r) => r.actorName,
      hideOnMobile: true,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-sm text-ink">{r.actorName}</p>
          <p className="truncate text-xs text-muted">{r.actorRole}</p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      sortValue: (r) => r.action,
      render: (r) => (
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-cream px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
              {r.action}
            </code>
            <Badge tone="neutral">{groupOf(r.action)}</Badge>
          </p>
          <p className="mt-1 truncate text-xs text-muted">{r.detail}</p>
        </div>
      ),
    },
    {
      key: 'entity',
      header: 'Record',
      hideOnMobile: true,
      sortValue: (r) => r.entity,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-ink">{r.entity}</p>
          <p className="truncate font-mono text-[11px] text-muted">{r.entityId}</p>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone="brand">{stats.total} entries</Badge>
          <Badge tone="neutral">{stats.today} today</Badge>
          <Badge tone="neutral">{stats.actors} actors</Badge>
          <DemoBadge />
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} icon={<Download className="size-4" />}>
          Export CSV
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Audit entries" value={stats.total} icon={<ScrollText className="size-5" />} tone="brand" hint="Newest first, capped at 500" />
        <StatCard label="Recorded today" value={stats.today} icon={<ShieldCheck className="size-5" />} />
        <StatCard label="Distinct actors" value={stats.actors} icon={<UserCog className="size-5" />} />
        <StatCard label="Attendance events" value={stats.attendance} icon={<ScrollText className="size-5" />} tone="success" />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => { setQuery(v); setPage(0) }}
          placeholder="Search action, actor or detail…"
        >
          <select
            value={group}
            onChange={(e) => { setGroup(e.target.value); setPage(0) }}
            aria-label="Filter by area"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All areas</option>
            <option value="Attendance">Attendance</option>
            <option value="Biometrics">Biometrics</option>
            <option value="Enrolment">Enrolment</option>
            <option value="Accounts">Accounts</option>
            <option value="Configuration">Configuration</option>
            <option value="Academic & devices">Academic & devices</option>
            <option value="Other">Other</option>
          </select>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.id}
          caption="Audit log"
          empty={
            <EmptyState
              icon={<ScrollText className="size-7" />}
              title={query || group !== 'all' ? 'No entries match these filters' : 'Nothing recorded yet'}
              description={
                query || group !== 'all'
                  ? 'Try a different search term or area.'
                  : 'Sign-ins, enrolment decisions, session changes and attendance confirmations all appear here.'
              }
              action={
                query || group !== 'all' ? (
                  <Button variant="outline" onClick={() => { setQuery(''); setGroup('all') }}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          }
        />

        <div className="border-t border-line">
          <Pagination
            page={safePage}
            pageCount={pageCount}
            total={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      </Card>

      <p className="text-xs leading-relaxed text-muted">
        The audit log is append-only in the service layer and capped at the most recent 500
        entries while the store is local. The backend must keep a durable, tamper-evident log —
        including every biometric access event — retained per institutional policy.
      </p>
    </div>
  )
}
