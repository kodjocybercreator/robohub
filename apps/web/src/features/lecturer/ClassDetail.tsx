import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Mail,
  Pencil,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { Tabs } from '@/components/ui/Tabs'
import { DataTable, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, Input, Select } from '@/components/ui/Form'
import { ClassFormModal } from '@/components/classes/ClassFormModal'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classView, rosterForSection } from '@/services/classes'
import { sessionRowsForSection } from '@/services/attendance'
import {
  decideEnrolment,
  generateInvitation,
  replaceInvitation,
  revokeInvitation,
  setEnrolmentDeadline,
} from '@/services/enrolments'
import { ServiceError, type Actor } from '@/services/core'
import { enrolmentUrl, enrolmentMessage, whatsappShare, mailtoShare } from '@/lib/links'
import { copyText, formatDate, formatDateTime, formatPercent, formatRelative } from '@/lib/format'
import type { EnrolmentInvitation } from '@/store/types'

export default function ClassDetail() {
  const { sectionId = '' } = useParams()
  const { session, can } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [tab, setTab] = useState('roster')
  const [statusFilter, setStatusFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [linkModal, setLinkModal] = useState(false)
  const [deadline, setDeadline] = useState('')
  const [editOpen, setEditOpen] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'unknown',
    role: session?.role ?? 'lecturer',
    name: session?.displayName ?? 'Lecturer',
  }

  const section = db.sections.find((s) => s.id === sectionId)
  const view = useMemo(
    () => (section ? classView(db, section) : null),
    [db, section],
  )
  const roster = useMemo(() => rosterForSection(db, sectionId), [db, sectionId])
  const sessionRows = useMemo(() => sessionRowsForSection(db, sectionId), [db, sectionId])

  const isOwner = Boolean(section && session?.lecturerId === section.lecturerId)
  const canEdit = can('lecturer.classes.edit')

  const invitation: EnrolmentInvitation | null = view?.invitation ?? null

  const pending = roster.filter((r) => r.enrolment.status === 'pending')

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roster.filter((r) => {
      const matchesStatus = statusFilter === 'all' || r.enrolment.status === statusFilter
      const matchesQuery =
        !q ||
        `${r.student.fullName} ${r.student.universityId} ${r.student.programme}`
          .toLowerCase()
          .includes(q)
      return matchesStatus && matchesQuery
    })
  }, [roster, statusFilter, query])

  if (!section || !view) {
    return (
      <EmptyState
        icon={<Users className="size-7" />}
        title="Class not found"
        description="This class may have been archived, or it belongs to another lecturer."
        action={
          <Link to="/lecturer/classes">
            <Button variant="outline">Back to my classes</Button>
          </Link>
        }
      />
    )
  }

  const course = view.course

  function guard(fn: () => void) {
    try {
      fn()
    } catch (err) {
      toast.error(
        'Action failed',
        err instanceof ServiceError || err instanceof Error ? err.message : 'Unexpected error.',
      )
    }
  }

  function decide(enrolmentId: string, status: 'enrolled' | 'rejected') {
    guard(() => {
      update((d) => decideEnrolment(d, enrolmentId, status, actor))
      toast.success(
        status === 'enrolled' ? 'Student approved' : 'Request declined',
        status === 'enrolled' ? 'They can now attend class sessions.' : 'The student was notified.',
      )
    })
  }

  function generate() {
    guard(() => {
      const inv = update((d) => generateInvitation(d, sectionId, actor, 30))
      setDeadline(inv.enrolmentDeadline)
      toast.success('Enrolment link created', 'Share it with your whole class.')
    })
  }

  function replace() {
    guard(() => {
      update((d) => replaceInvitation(d, sectionId, actor, 30))
      toast.info('Link replaced', 'The previous link no longer works.')
    })
  }

  function revoke() {
    if (!invitation) return
    if (!window.confirm('Revoke this enrolment link? Students currently using it will be blocked.')) return
    guard(() => {
      update((d) => revokeInvitation(d, invitation.id, actor, 'Revoked by lecturer'))
      toast.info('Link revoked', 'Generate a new one whenever you are ready.')
    })
  }

  function saveDeadline() {
    if (!invitation || !deadline) return
    guard(() => {
      update((d) => setEnrolmentDeadline(d, invitation.id, deadline, actor))
      toast.success('Deadline updated', formatDate(deadline))
      setLinkModal(false)
    })
  }

  async function copyLink() {
    if (!invitation) return
    const ok = await copyText(enrolmentUrl(invitation.token))
    if (ok) toast.success('Link copied', 'Paste it into your class group.')
    else toast.error('Could not copy', 'Copy the address from the share dialog instead.')
  }

  const rosterColumns: Column<(typeof roster)[number]>[] = [
    {
      key: 'name',
      header: 'Student',
      sortValue: (r) => r.student.fullName,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{r.student.fullName}</p>
          <p className="truncate text-xs text-muted">{r.student.universityId}</p>
        </div>
      ),
    },
    {
      key: 'programme',
      header: 'Programme',
      sortValue: (r) => r.student.programme,
      render: (r) => (
        <div>
          <p className="text-ink">{r.student.programme}</p>
          <p className="text-xs text-muted">Level {r.student.level}</p>
        </div>
      ),
      hideOnMobile: true,
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.enrolment.status,
      render: (r) => <StatusBadge status={r.enrolment.status} />,
    },
    {
      key: 'rate',
      header: 'Attendance',
      sortValue: (r) => r.rate,
      align: 'right',
      render: (r) => (
        <span
          className={`font-bold tabular ${r.rate >= 75 ? 'text-success' : r.rate >= 50 ? 'text-warning' : 'text-danger'}`}
        >
          {r.sessionCount ? formatPercent(r.rate) : '—'}
        </span>
      ),
    },
    {
      key: 'sessions',
      header: 'Attended',
      sortValue: (r) => r.attended,
      align: 'right',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular text-muted">
          {r.attended}/{r.sessionCount}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        r.enrolment.status === 'pending' ? (
          <span className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="success"
              onClick={() => decide(r.enrolment.id, 'enrolled')}
              icon={<Check className="size-4" />}
              aria-label={`Approve ${r.student.fullName}`}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => decide(r.enrolment.id, 'rejected')}
              icon={<X className="size-4" />}
              aria-label={`Decline ${r.student.fullName}`}
            >
              Decline
            </Button>
          </span>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
  ]

  const sessionColumns: Column<(typeof sessionRows)[number]>[] = [
    {
      key: 'date',
      header: 'Session',
      sortValue: (r) => r.session.startsAt,
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{formatDate(r.session.startsAt)}</p>
          <p className="text-xs text-muted">{formatDateTime(r.session.startsAt)}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.session.status} />,
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      sortValue: (r) => r.present,
      render: (r) => (
        <span className="font-bold tabular text-ink">
          {r.present}/{r.enrolled}
        </span>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      align: 'right',
      sortValue: (r) => r.rate,
      render: (r) => (
        <span className={`font-bold tabular ${r.rate >= 75 ? 'text-success' : 'text-warning'}`}>
          {formatPercent(r.rate)}
        </span>
      ),
    },
    {
      key: 'beacon',
      header: 'Beacon',
      align: 'right',
      hideOnMobile: true,
      render: (r) => (
        <span className="tabular text-muted">
          {db.beacons.find((b) => b.id === r.session.beaconId)?.deviceId ?? '—'}
        </span>
      ),
    },
  ]

  const shareUrl = invitation ? enrolmentUrl(invitation.token) : ''
  const message = enrolmentMessage(
    `${course.code} ${section.name}`,
    shareUrl,
    invitation ? formatDate(invitation.enrolmentDeadline) : '—',
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/lecturer/classes"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-deep"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            My classes
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="brand">{course.code}</Badge>
            <Badge tone="neutral">{section.name}</Badge>
            {section.requiresApproval && <Badge tone="warning">Approval required</Badge>}
          </div>
          <h2 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-ink">
            {course.title}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {view.lecturer.fullName} · {section.capacity} capacity ·{' '}
            {section.schedule.length
              ? section.schedule
                  .map((s) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][s.day]} ${s.startTime}–${s.endTime}`)
                  .join(', ')
              : 'No fixed schedule'}
          </p>
        </div>

        <div className="flex gap-2">
          {isOwner && canEdit && (
            <Button
              variant="outline"
              onClick={() => setEditOpen(true)}
              icon={<Pencil className="size-4" />}
            >
              Edit class
            </Button>
          )}
          <Link to="/lecturer/start">
            <Button variant="outline" icon={<ExternalLink className="size-4" />}>
              Start attendance
            </Button>
          </Link>
          <Link to="/lecturer/enrolments">
            <Button variant="ghost" icon={<Users className="size-4" />}>
              Enrolment
            </Button>
          </Link>
        </div>
      </div>

      <ClassFormModal
        open={editOpen}
        section={section}
        lecturerId={session?.lecturerId ?? ''}
        onClose={() => setEditOpen(false)}
      />

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Enrolled" value={view.enrolledCount} icon={<Users className="size-5" />} tone="brand" hint={`of ${section.capacity} seats`} />
        <StatCard label="Pending" value={view.pendingCount} icon={<Check className="size-5" />} tone={view.pendingCount ? 'warning' : 'default'} />
        <StatCard label="Sessions run" value={view.totalSessions} icon={<Link2 className="size-5" />} />
        <StatCard label="Attendance" value={view.attendanceRate} suffix="%" icon={<Check className="size-5" />} tone={view.attendanceRate >= 75 ? 'success' : 'warning'} />
      </div>

      {/* Pending approval banner */}
      {pending.length > 0 && isOwner && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm font-semibold text-warning">
            {pending.length} student{pending.length === 1 ? '' : 's'} waiting for approval
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="success" onClick={() => setTab('roster')} icon={<Check className="size-4" />}>
              Review
            </Button>
          </div>
        </motion.div>
      )}

      <Tabs
        items={[
          { id: 'roster', label: 'Roster', count: roster.length, icon: <Users className="size-4" /> },
          { id: 'sessions', label: 'Sessions', count: sessionRows.length },
          { id: 'link', label: 'Enrolment link' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'roster' && (
        <Card>
          <TableToolbarLike
            query={query}
            onQuery={setQuery}
            statusFilter={statusFilter}
            onStatus={setStatusFilter}
          />
          <DataTable
            columns={rosterColumns}
            rows={filteredRoster}
            getRowId={(r) => r.enrolment.id}
            caption={`Roster for ${course.code} ${section.name}`}
            empty={
              <EmptyState
                icon={<Users className="size-7" />}
                title="No students match these filters"
                description="Clear the filters, or share an enrolment link to start filling the roster."
              />
            }
          />
        </Card>
      )}

      {tab === 'sessions' && (
        <Card>
          <CardHeader title="Attendance sessions" description="Every session run for this class" />
          <DataTable
            columns={sessionColumns}
            rows={sessionRows}
            getRowId={(r) => r.session.id}
            caption={`Sessions for ${course.code}`}
            empty={
              <EmptyState
                icon={<Users className="size-7" />}
                title="No sessions yet"
                description="Start an attendance session and it will appear here with live counts."
                action={
                  <Link to="/lecturer/start">
                    <Button icon={<ExternalLink className="size-4" />}>Start attendance</Button>
                  </Link>
                }
              />
            }
          />
        </Card>
      )}

      {tab === 'link' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Enrolment link"
              description="One secure link covers the whole class"
              actions={invitation && <StatusBadge status="active" />}
            />
            <CardBody className="space-y-4">
              {invitation ? (
                <>
                  <div className="rounded-xl border border-line bg-cream-light p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Shareable URL</p>
                    <p className="mt-1.5 break-all font-mono text-xs text-ink">{shareUrl}</p>
                  </div>

                  <dl className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-line p-3">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-muted">Deadline</dt>
                      <dd className="mt-1 text-sm font-semibold text-ink">
                        {formatDate(invitation.enrolmentDeadline)}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-line p-3">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-muted">Opened</dt>
                      <dd className="mt-1 text-sm font-semibold tabular text-ink">
                        {invitation.viewCount}×
                      </dd>
                    </div>
                    <div className="rounded-lg border border-line p-3">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-muted">Created</dt>
                      <dd className="mt-1 text-sm font-semibold text-ink">
                        {formatDate(invitation.createdAt)}
                      </dd>
                    </div>
                    <div className="rounded-lg border border-line p-3">
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-muted">Token</dt>
                      <dd className="mt-1 truncate font-mono text-xs text-ink">…{invitation.token.slice(-12)}</dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap gap-2">
                    <Button onClick={copyLink} icon={<Copy className="size-4" />}>
                      Copy link
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDeadline(invitation.enrolmentDeadline.slice(0, 10))
                        setLinkModal(true)
                      }}
                    >
                      Change deadline
                    </Button>
                    <Button variant="outline" onClick={replace} icon={<RefreshCw className="size-4" />}>
                      Replace
                    </Button>
                    <Button variant="danger" onClick={revoke} icon={<Trash2 className="size-4" />}>
                      Revoke
                    </Button>
                  </div>

                  <div className="border-t border-line pt-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Share with your class
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <a
                        href={whatsappShare(message)}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink"
                      >
                        WhatsApp
                      </a>
                      <a
                        href={mailtoShare(
                          `Enrolment: ${course.code} ${section.name}`,
                          message,
                        )}
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink"
                      >
                        <Mail className="size-4" aria-hidden="true" />
                        Email
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyText(message)
                          if (ok) toast.success('Message copied', 'Ready to paste into your group.')
                          else toast.error('Could not copy')
                        }}
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink"
                      >
                        <Copy className="size-4" aria-hidden="true" />
                        Copy message
                      </button>
                    </div>
                  </div>

                  <p className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                    This link never shows student names or records. Students confirm their
                    identity with their University ID and full name before joining.
                  </p>
                </>
              ) : (
                <EmptyState
                  icon={<Link2 className="size-7" />}
                  title="No enrolment link yet"
                  description="Generate one secure link and share it with the whole class. You can revoke or replace it at any time."
                  action={isOwner && <Button onClick={generate}>Generate link</Button>}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="How enrolment works"
              description="Enforcement is duplicated server-side once the backend lands"
            />
            <CardBody>
              <ol className="space-y-4">
                {[
                  ['One link per class', 'A single random token covers every student — links are not issued individually.'],
                  ['Identity check', 'The student must enter a University ID that exists and a full name matching the record.'],
                  ['Unique enrolment', 'A student can only hold one enrolment per class. Repeats are refused.'],
                  ['Approval (optional)', 'Turn on per class, or globally in settings, and review requests before students can attend.'],
                  ['Deadline', 'After the deadline the link stops accepting new enrolments.'],
                ].map(([title, body], i) => (
                  <li key={title} className="flex gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
                      {i + 1}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-ink">{title}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-muted">{body}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        </div>
      )}

      {/* Deadline modal */}
      <Modal
        open={linkModal}
        onClose={() => setLinkModal(false)}
        title="Change enrolment deadline"
        description="After this date the link stops accepting new enrolments."
        footer={
          <>
            <Button variant="ghost" onClick={() => setLinkModal(false)}>
              Cancel
            </Button>
            <Button onClick={saveDeadline} disabled={!deadline}>
              Save deadline
            </Button>
          </>
        }
      >
        <Field label="Enrolment closes" htmlFor="deadline" required>
          <Input
            id="deadline"
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </Field>
        <p className="mt-3 text-xs text-muted">
          Current deadline: {formatDate(invitation?.enrolmentDeadline)} ·{' '}
          {invitation ? formatRelative(invitation.enrolmentDeadline) : '—'}
        </p>
      </Modal>
    </div>
  )
}

/** Search + status filter bar used above the roster table. */
function TableToolbarLike({
  query,
  onQuery,
  statusFilter,
  onStatus,
}: {
  query: string
  onQuery: (v: string) => void
  statusFilter: string
  onStatus: (v: string) => void
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center">
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Search students…"
        aria-label="Search students"
        className="h-10 w-full rounded-lg border border-line bg-white px-3.5 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 sm:max-w-xs"
      />
      <label className="flex items-center gap-2 text-sm text-muted">
        <span className="sr-only sm:not-sr-only">Status</span>
        <Select
          value={statusFilter}
          onChange={(e) => onStatus(e.target.value)}
          aria-label="Filter by enrolment status"
          className="h-10 max-w-[11rem]"
        >
          <option value="all">All statuses</option>
          <option value="enrolled">Enrolled</option>
          <option value="pending">Pending</option>
          <option value="rejected">Rejected</option>
          <option value="withdrawn">Withdrawn</option>
          <option value="suspended">Suspended</option>
        </Select>
      </label>
    </div>
  )
}
