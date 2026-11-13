import { useMemo, useState } from 'react'
import { CalendarCheck, CheckCircle2, Download, FileText, MinusCircle, XCircle } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { studentClassViews } from '@/services/classes'
import { downloadCsv, downloadPdf } from '@/lib/export'
import { formatDate, formatDateTime, formatTime, percent } from '@/lib/format'
import type { AttendanceRecord, AttendanceSession } from '@/store/types'

type RowStatus = 'present' | 'failed' | 'missed'

interface HistoryRow {
  id: string
  session: AttendanceSession
  record: AttendanceRecord | null
  status: RowStatus
  courseCode: string
  courseTitle: string
  sectionName: string
}

const PAGE_SIZE = 8

const statusMeta: Record<RowStatus, { label: string; icon: React.ReactNode }> = {
  present: { label: 'Present', icon: <CheckCircle2 className="size-4" aria-hidden="true" /> },
  failed: { label: 'Failed check', icon: <XCircle className="size-4" aria-hidden="true" /> },
  missed: { label: 'No record', icon: <MinusCircle className="size-4" aria-hidden="true" /> },
}

/**
 * The student's own attendance trail.
 *
 * One row per session of every class they are enrolled in — including
 * sessions they did not attend, so the record is honest rather than
 * flattering. Only the signed-in student's own records are ever read here.
 */
export default function StudentHistory() {
  const { session } = useAuth()
  const { db } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | RowStatus>('all')
  const [classFilter, setClassFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<HistoryRow | null>(null)

  const studentId = session?.studentId ?? ''

  const classes = useMemo(
    () => (studentId ? studentClassViews(db, studentId) : []),
    [db, studentId],
  )
  const enrolled = useMemo(
    () => classes.filter((c) => c.enrolment.status === 'enrolled'),
    [classes],
  )

  const rows = useMemo<HistoryRow[]>(() => {
    if (!studentId) return []
    const bySection = new Map(enrolled.map((c) => [c.section.id, c]))

    return db.sessions
      .filter((s) => bySection.has(s.courseSectionId))
      .map((session) => {
        const view = bySection.get(session.courseSectionId)!
        const record =
          db.records.find((r) => r.session_id === session.id && r.studentId === studentId) ??
          null
        const status: RowStatus = record ? (record.status === 'present' ? 'present' : 'failed') : 'missed'
        return {
          id: session.id,
          session,
          record,
          status,
          courseCode: view.course.code,
          courseTitle: view.course.title,
          sectionName: view.section.name,
        } satisfies HistoryRow
      })
      .sort((a, b) => b.session.startsAt.localeCompare(a.session.startsAt))
  }, [db, enrolled, studentId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (classFilter !== 'all' && r.session.courseSectionId !== classFilter) return false
      if (!q) return true
      return `${r.courseCode} ${r.courseTitle} ${r.sectionName} ${r.record?.reference ?? ''} ${formatDate(r.session.startsAt)}`
        .toLowerCase()
        .includes(q)
    })
  }, [rows, query, statusFilter, classFilter])

  const stats = useMemo(() => {
    const present = rows.filter((r) => r.status === 'present').length
    const failed = rows.filter((r) => r.status === 'failed').length
    const missed = rows.filter((r) => r.status === 'missed').length
    return {
      present,
      failed,
      missed,
      rate: percent(present, rows.length),
      references: rows.filter((r) => r.record?.reference).length,
    }
  }, [rows])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filtered, safePage, PAGE_SIZE)

  function resetPage(next: number) {
    setPage(next)
  }

  function exportRows() {
    return filtered.map((r) => [
      formatDate(r.session.startsAt),
      formatTime(r.session.startsAt),
      r.courseCode,
      r.courseTitle,
      r.sectionName,
      statusMeta[r.status].label,
      r.record?.reference ?? '—',
      r.record ? formatDateTime(r.record.recordedAt) : '—',
      r.record?.beaconDeviceId ?? '—',
      r.record?.rssi ?? '—',
    ])
  }

  const exportHeaders = [
    'Date',
    'Start',
    'Course',
    'Title',
    'Class',
    'Status',
    'Reference',
    'Recorded at',
    'Beacon',
    'Signal (dBm)',
  ]

  function toCsv() {
    if (filtered.length === 0) return toast.info('Nothing to export', 'Adjust your filters first.')
    downloadCsv('robohub-my-attendance', exportHeaders, exportRows())
    toast.success('CSV downloaded', `${filtered.length} record${filtered.length === 1 ? '' : 's'} exported.`)
  }

  async function toPdf() {
    if (filtered.length === 0) return toast.info('Nothing to export', 'Adjust your filters first.')
    await downloadPdf(
      'robohub-my-attendance',
      'Attendance record',
      `${session?.displayName ?? 'Student'} · ${session?.email ?? ''}`,
      exportHeaders,
      exportRows(),
      db.settings.institutionName || 'ROBOHUB Attendance System',
    )
    toast.success('PDF downloaded', 'Your attendance record is ready.')
  }

  const columns: Column<HistoryRow>[] = [
    {
      key: 'session',
      header: 'Session',
      sortValue: (r) => r.session.startsAt,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">
            {r.courseCode} · {r.sectionName}
          </p>
          <p className="truncate text-xs text-muted">
            {formatDate(r.session.startsAt)} · {formatTime(r.session.startsAt)}–
            {formatTime(r.session.endsAt)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <span
            className={
              r.status === 'present'
                ? 'text-success'
                : r.status === 'failed'
                  ? 'text-danger'
                  : 'text-muted'
            }
          >
            {statusMeta[r.status].icon}
          </span>
          <span className="text-sm font-semibold text-ink">{statusMeta[r.status].label}</span>
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular text-xs font-semibold text-ink">
          {r.record?.reference ?? '—'}
        </span>
      ),
    },
    {
      key: 'recorded',
      header: 'Recorded',
      hideOnMobile: true,
      sortValue: (r) => r.record?.recordedAt ?? '',
      render: (r) => (
        <span className="tabular text-muted">
          {r.record ? formatDateTime(r.record.recordedAt) : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Button size="sm" variant="outline" onClick={() => setOpen(r)}>
          Details
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{enrolled.length} active classes</Badge>
          <Badge tone="neutral">{stats.references} confirmed records</Badge>
          <DemoBadge />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={toCsv} icon={<Download className="size-4" />}>
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={toPdf} icon={<FileText className="size-4" />}>
            PDF
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Sessions attended"
          value={stats.present}
          icon={<CheckCircle2 className="size-5" />}
          tone="success"
          hint={`of ${rows.length} sessions in your classes`}
        />
        <StatCard
          label="Attendance rate"
          value={stats.rate}
          suffix="%"
          icon={<CalendarCheck className="size-5" />}
          tone={stats.rate >= 75 ? 'success' : 'warning'}
          hint={stats.rate >= 75 ? 'Above the 75% target' : 'Aim to keep this above 75%'}
        />
        <StatCard
          label="Failed checks"
          value={stats.failed}
          icon={<XCircle className="size-5" />}
          tone={stats.failed ? 'warning' : 'default'}
          hint="Verification did not complete"
        />
        <StatCard
          label="Sessions missed"
          value={stats.missed}
          icon={<MinusCircle className="size-5" />}
          tone={stats.missed ? 'warning' : 'default'}
          hint="No record exists for these"
        />
      </div>

      <Card>
        <TableToolbar
          search={query}
          onSearch={(v) => {
            setQuery(v)
            resetPage(0)
          }}
          placeholder="Search course, class or reference…"
        >
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value)
              resetPage(0)
            }}
            aria-label="Filter by class"
            className="h-10 max-w-[14rem] rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All classes</option>
            {enrolled.map((c) => (
              <option key={c.section.id} value={c.section.id}>
                {c.course.code} · {c.section.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | RowStatus)
              resetPage(0)
            }}
            aria-label="Filter by attendance status"
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="all">All statuses</option>
            <option value="present">Present</option>
            <option value="failed">Failed check</option>
            <option value="missed">No record</option>
          </select>
        </TableToolbar>

        <DataTable
          columns={columns}
          rows={visible}
          getRowId={(r) => r.id}
          caption="Attendance history"
          empty={
            <EmptyState
              icon={<CalendarCheck className="size-7" />}
              title={
                query || statusFilter !== 'all' || classFilter !== 'all'
                  ? 'No sessions match these filters'
                  : 'No attendance sessions yet'
              }
              description={
                query || statusFilter !== 'all' || classFilter !== 'all'
                  ? 'Try clearing the search or choosing a different status.'
                  : 'Sessions for your classes will appear here as soon as your lecturer runs them.'
              }
              action={
                query || statusFilter !== 'all' || classFilter !== 'all' ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery('')
                      setStatusFilter('all')
                      setClassFilter('all')
                      resetPage(0)
                    }}
                  >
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
            onPageChange={resetPage}
          />
        </div>
      </Card>

      <p className="text-xs leading-relaxed text-muted">
        A record is written only after every check passes: a valid QR code, your identity, an
        active enrolment, no duplicate submission and a classroom beacon your phone actually
        heard. Nothing here is editable by students.
      </p>

      {/* Detail */}
      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        size="lg"
        title={open ? `${open.courseCode} · ${open.sectionName}` : ''}
        description={open ? `${open.courseTitle} — ${formatDateTime(open.session.startsAt)}` : ''}
        footer={
          <Button variant="ghost" onClick={() => setOpen(null)}>
            Close
          </Button>
        }
      >
        {open && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                status={
                  open.status === 'present'
                    ? 'present'
                    : open.status === 'failed'
                      ? 'failed'
                      : 'expired'
                }
              />
              <Badge tone="neutral">
                {open.session.durationMinutes} min session
              </Badge>
              <Badge tone="neutral">
                Beacon {open.record?.beaconDeviceId ?? '—'}
              </Badge>
            </div>

            <dl className="divide-y divide-line overflow-hidden rounded-xl border border-line text-sm">
              <Detail label="Session window" value={`${formatTime(open.session.startsAt)} – ${formatTime(open.session.endsAt)}`} />
              <Detail
                label="Recorded at"
                value={open.record ? formatDateTime(open.record.recordedAt) : 'No record written'}
              />
              <Detail label="Reference" value={open.record?.reference ?? '—'} />
              <Detail
                label="Verification"
                value={
                  open.record
                    ? open.record.verificationMethod === 'ble-native'
                      ? 'Native Bluetooth scan'
                      : 'Bluetooth scan (web preview)'
                    : '—'
                }
              />
              <Detail
                label="Signal"
                value={open.record?.rssi !== null && open.record?.rssi !== undefined ? `${open.record.rssi} dBm` : '—'}
              />
              <Detail label="Classroom" value={db.classrooms.find((c) => c.id === open.session.classroomId)?.code ?? '—'} />
            </dl>

            <div
              className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                open.status === 'present'
                  ? 'border-success/30 bg-success-soft text-success'
                  : open.status === 'failed'
                    ? 'border-danger/30 bg-danger-soft text-danger'
                    : 'border-line bg-cream-light text-muted'
              }`}
            >
              {open.status === 'present'
                ? 'All ten checks passed and this attendance was confirmed by the server.'
                : open.status === 'failed'
                  ? 'Verification did not complete for this session, so no attendance was recorded.'
                  : 'No check-in was recorded for this session. If you attended, ask your lecturer about it.'}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink">{value}</dd>
    </div>
  )
}
