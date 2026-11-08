import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, Download, Radio } from 'lucide-react'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { downloadCsv } from '@/lib/export'
import { formatDate, formatDateTime, formatPercent, formatTime } from '@/lib/format'

export default function SessionsList() {
  const { session } = useAuth()
  const { db } = useStore()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [openId, setOpenId] = useState<string | null>(null)

  const classLabel = (sectionId: string) => {
    const section = db.sections.find((s) => s.id === sectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : null
    return course ? `${course.code} ${section?.name ?? ''}` : 'Class'
  }

  const all = useMemo(
    () =>
      db.sessions
        .filter((s) => !session?.lecturerId || s.lecturerId === session.lecturerId)
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    [db, session],
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all
      .map((s) => {
        const present = db.records.filter((r) => r.session_id === s.id && r.status === 'present').length
        const enrolled = db.enrolments.filter(
          (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
        ).length
        return {
          session: s,
          present,
          enrolled,
          rate: enrolled ? Math.round((present / enrolled) * 100) : 0,
        }
      })
      .filter((r) => (status === 'all' ? true : r.session.status === status))
      .filter((r) =>
        !q
          ? true
          : `${classLabel(r.session.courseSectionId)} ${formatDate(r.session.startsAt)}`
              .toLowerCase()
              .includes(q),
      )
  }, [all, db, query, status])

  const stats = useMemo(
    () => ({
      total: all.length,
      live: all.filter((s) => s.status === 'active' || s.status === 'paused').length,
      avg: (() => {
        const ended = all.filter((s) => s.status === 'ended')
        if (!ended.length) return 0
        const rates = ended.map((s) => {
          const present = db.records.filter((r) => r.session_id === s.id && r.status === 'present').length
          const enrolled = db.enrolments.filter(
            (e) => e.courseSectionId === s.courseSectionId && e.status === 'enrolled',
          ).length
          return enrolled ? (present / enrolled) * 100 : 0
        })
        return Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
      })(),
    }),
    [all, db],
  )

  function exportCsv() {
    downloadCsv(
      'robohub-sessions',
      ['Course', 'Class', 'Date', 'Start', 'End', 'Status', 'Present', 'Enrolled', 'Rate %', 'Beacon'],
      rows.map((r) => [
        db.courses.find((c) => c.id === db.sections.find((s) => s.id === r.session.courseSectionId)?.courseId)?.code ?? '',
        db.sections.find((s) => s.id === r.session.courseSectionId)?.name ?? '',
        formatDate(r.session.startsAt),
        formatTime(r.session.startsAt),
        formatTime(r.session.endsAt),
        r.session.status,
        r.present,
        r.enrolled,
        r.rate,
        db.beacons.find((b) => b.id === r.session.beaconId)?.deviceId ?? '',
      ]),
    )
    toast.success('Export started', 'Your CSV download is on its way.')
  }

  const open = openId ? rows.find((r) => r.session.id === openId) : null
  const attendees = open
    ? db.records
        .filter((r) => r.session_id === open.session.id && r.status === 'present')
        .map((r) => ({
          record: r,
          student: db.students.find((s) => s.id === r.studentId),
        }))
        .filter((x): x is NonNullable<typeof x> => Boolean(x.student))
    : []

  const columns: Column<(typeof rows)[number]>[] = [
    {
      key: 'session',
      header: 'Session',
      sortValue: (r) => r.session.startsAt,
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{classLabel(r.session.courseSectionId)}</p>
          <p className="text-xs text-muted">
            {formatDate(r.session.startsAt)} · {formatTime(r.session.startsAt)}–{formatTime(r.session.endsAt)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.session.status,
      render: (r) => <StatusBadge status={r.session.status} />,
    },
    {
      key: 'attended',
      header: 'Attended',
      sortValue: (r) => r.present,
      align: 'right',
      render: (r) => (
        <span className="font-bold tabular text-ink">
          {r.present}/{r.enrolled}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      sortValue: (r) => r.rate,
      align: 'right',
      render: (r) => (
        <span className={`font-bold tabular ${r.rate >= 75 ? 'text-success' : r.rate >= 50 ? 'text-warning' : 'text-danger'}`}>
          {formatPercent(r.rate)}
        </span>
      ),
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      hideOnMobile: true,
      render: (r) => <span className="tabular text-muted">{r.session.durationMinutes} min</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Button size="sm" variant="outline" onClick={() => setOpenId(r.session.id)}>
          View
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total sessions" value={stats.total} icon={<CalendarCheck className="size-5" />} tone="brand" />
        <StatCard label="Running now" value={stats.live} icon={<Radio className="size-5" />} tone={stats.live ? 'success' : 'default'} />
        <StatCard label="Average attendance" value={stats.avg} suffix="%" icon={<CalendarCheck className="size-5" />} tone={stats.avg >= 75 ? 'success' : 'warning'} />
      </div>

      <Card>
        <TableToolbar search={query} onSearch={setQuery} placeholder="Search sessions…">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by session status"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="ended">Ended</option>
            <option value="expired">Expired</option>
          </select>
          <Button variant="outline" size="sm" onClick={exportCsv} icon={<Download className="size-4" />}>
            Export CSV
          </Button>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={rows}
          getRowId={(r) => r.session.id}
          caption="Attendance sessions"
          empty={
            <EmptyState
              icon={<CalendarCheck className="size-7" />}
              title={query || status !== 'all' ? 'No sessions match these filters' : 'No sessions yet'}
              description={
                query || status !== 'all'
                  ? 'Try clearing the search or status filter.'
                  : 'Start your first attendance session and it will be listed here.'
              }
              action={
                <Link to="/lecturer/start">
                  <Button>Start attendance</Button>
                </Link>
              }
            />
          }
        />
        <CardBody className="border-t border-line">
          <p className="text-xs text-muted">
            {rows.length} session{rows.length === 1 ? '' : 's'} shown
          </p>
        </CardBody>
      </Card>

      {/* Session detail */}
      <Modal
        open={Boolean(open)}
        onClose={() => setOpenId(null)}
        size="lg"
        title={open ? classLabel(open.session.courseSectionId) : ''}
        description={open ? `${formatDateTime(open.session.startsAt)} · ${open.session.durationMinutes} minutes` : ''}
        footer={
          <Button variant="ghost" onClick={() => setOpenId(null)}>
            Close
          </Button>
        }
      >
        {open && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Mini label="Present" value={`${open.present}`} tone="text-success" />
              <Mini label="Enrolled" value={`${open.enrolled}`} tone="text-ink" />
              <Mini label="Rate" value={formatPercent(open.rate)} tone={open.rate >= 75 ? 'text-success' : 'text-warning'} />
            </div>

            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">Beacon {db.beacons.find((b) => b.id === open.session.beaconId)?.deviceId ?? '—'}</Badge>
              <Badge tone="neutral">Room {db.classrooms.find((c) => c.id === open.session.classroomId)?.code ?? '—'}</Badge>
              <StatusBadge status={open.session.status} />
            </div>

            <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
              {attendees.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted">No confirmed attendance.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {attendees.map(({ record, student }) => (
                    <li key={record.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{student!.fullName}</p>
                        <p className="truncate text-xs tabular text-muted">{student!.universityId}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs font-semibold tabular text-ink">{formatTime(record.recordedAt)}</p>
                        <p className="text-[11px] tabular text-muted">{record.reference}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Mini({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl border border-line bg-cream-light px-3 py-2.5 text-center">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={`font-display text-xl font-extrabold tabular ${tone}`}>{value}</p>
    </div>
  )
}
