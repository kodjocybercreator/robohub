import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Link2,
  ListChecks,
  Mail,
  RefreshCw,
  SearchX,
  Send,
  Users,
  XCircle,
} from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { DataTable, TableToolbar, type Column } from '@/components/ui/Table'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EmptyState, StatCard, Avatar } from '@/components/ui/Feedback'
import { Modal } from '@/components/ui/Modal'
import { Field, FormError, Textarea } from '@/components/ui/Form'
import { Tabs } from '@/components/ui/Tabs'
import { Pagination, paginate } from '@/components/ui/Pagination'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { decideEnrolment, generateInvitation, replaceInvitation, revokeInvitation } from '@/services/enrolments'
import type { Actor } from '@/services/core'
import { enrolmentUrl, enrolmentMessage, mailtoShare, whatsappShare } from '@/lib/links'
import { downloadCsv } from '@/lib/export'
import { formatDate, formatRelative } from '@/lib/format'
import type { ClassEnrolment, EnrolmentInvitation } from '@/store/types'

const PAGE_SIZE = 10

interface EnrolRow {
  enrolment: ClassEnrolment
  studentName: string
  universityId: string
  courseCode: string
  sectionName: string
  lecturerName: string
}

interface InviteRow {
  invitation: EnrolmentInvitation
  courseCode: string
  sectionName: string
  lecturerName: string
  enrolled: number
  expired: boolean
}

type TabId = 'pending' | 'roster' | 'links'

export default function Enrolments() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()

  const [tab, setTab] = useState<TabId>('pending')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(0)

  const [decision, setDecision] = useState<{
    enrolment: ClassEnrolment
    studentName: string
    className: string
    status: 'enrolled' | 'rejected'
  } | null>(null)
  const [note, setNote] = useState('')
  const [decisionError, setDecisionError] = useState('')
  const [busy, setBusy] = useState(false)

  const actor: Actor = {
    id: session?.userId ?? 'admin',
    role: session?.role ?? 'admin',
    name: session?.displayName ?? 'Administrator',
  }

  /* ---------------- Derived data ---------------- */

  const pending = useMemo<EnrolRow[]>(
    () =>
      db.enrolments
        .filter((e) => e.status === 'pending')
        .map(toRow)
        .sort((a, b) => b.enrolment.requestedAt.localeCompare(a.enrolment.requestedAt)),
    [db],
  )

  function toRow(enrolment: ClassEnrolment): EnrolRow {
    const section = db.sections.find((s) => s.id === enrolment.courseSectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
    const student = db.students.find((s) => s.id === enrolment.studentId)
    const lecturer = section ? db.lecturers.find((l) => l.id === section.lecturerId) : undefined
    return {
      enrolment,
      studentName: student?.fullName ?? 'Unknown student',
      universityId: student?.universityId ?? '—',
      courseCode: course?.code ?? '—',
      sectionName: section?.name ?? '—',
      lecturerName: lecturer?.fullName ?? '—',
    }
  }

  const roster = useMemo<EnrolRow[]>(
    () => db.enrolments.map(toRow).sort((a, b) => a.studentName.localeCompare(b.studentName)),
    [db],
  )

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roster.filter((r) => {
      if (statusFilter !== 'all' && r.enrolment.status !== statusFilter) return false
      if (!q) return true
      return `${r.studentName} ${r.universityId} ${r.courseCode} ${r.sectionName} ${r.lecturerName}`
        .toLowerCase()
        .includes(q)
    })
  }, [roster, query, statusFilter])

  const invites = useMemo<InviteRow[]>(() => {
    return db.invitations
      .map((invitation) => {
        const section = db.sections.find((s) => s.id === invitation.courseSectionId)
        const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
        const lecturer = section ? db.lecturers.find((l) => l.id === section.lecturerId) : undefined
        return {
          invitation,
          courseCode: course?.code ?? '—',
          sectionName: section?.name ?? '—',
          lecturerName: lecturer?.fullName ?? '—',
          enrolled: db.enrolments.filter(
            (e) => e.courseSectionId === invitation.courseSectionId && e.status === 'enrolled',
          ).length,
          expired:
            invitation.revokedAt !== undefined ||
            !invitation.isActive ||
            new Date(invitation.expiresAt).getTime() < Date.now(),
        }
      })
      .sort((a, b) => b.invitation.createdAt.localeCompare(a.invitation.createdAt))
  }, [db])

  const activeInvites = invites.filter((i) => !i.expired)
  const classesWithoutLink = db.sections.filter(
    (s) =>
      !s.isArchived &&
      !db.invitations.some(
        (i) =>
          i.courseSectionId === s.id && i.isActive && !i.revokedAt &&
          new Date(i.expiresAt).getTime() > Date.now(),
      ),
  )

  const stats = {
    pending: pending.length,
    enrolled: db.enrolments.filter((e) => e.status === 'enrolled').length,
    rejected: db.enrolments.filter((e) => e.status === 'rejected').length,
    activeLinks: activeInvites.length,
  }

  const pageCount = Math.max(1, Math.ceil(filteredRoster.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = paginate(filteredRoster, safePage, PAGE_SIZE)

  /* ---------------- Actions ---------------- */

  function openDecision(row: EnrolRow, status: 'enrolled' | 'rejected') {
    setDecision({
      enrolment: row.enrolment,
      studentName: row.studentName,
      className: `${row.courseCode} ${row.sectionName}`,
      status,
    })
    setNote('')
    setDecisionError('')
  }

  async function confirmDecision(e: React.FormEvent) {
    e.preventDefault()
    if (!decision) return
    setDecisionError('')
    setBusy(true)
    try {
      await update((d) =>
        decideEnrolment(d, decision.enrolment.id, decision.status, actor, note.trim() || undefined),
      )
      toast.success(
        decision.status === 'enrolled' ? 'Enrolment approved' : 'Enrolment rejected',
        `${decision.studentName} — ${decision.className}`,
      )
      setDecision(null)
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Could not record the decision.')
    } finally {
      setBusy(false)
    }
  }

  async function copyLink(invitation: EnrolmentInvitation) {
    const url = enrolmentUrl(invitation.token)
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied', 'Paste it into the class group chat.')
    } catch {
      toast.info('Copy the link manually', url)
    }
  }

  function shareLinks(invitation: EnrolmentInvitation) {
    const url = enrolmentUrl(invitation.token)
    const section = db.sections.find((s) => s.id === invitation.courseSectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
    const className = course ? `${course.code} ${section?.name ?? ''}` : 'your class'
    const message = enrolmentMessage(className, url, formatDate(invitation.enrolmentDeadline))
    window.open(whatsappShare(message), '_blank', 'noopener')
    toast.info('WhatsApp opened', 'The enrolment message is pre-filled for you.')
  }

  function emailLink(invitation: EnrolmentInvitation) {
    const url = enrolmentUrl(invitation.token)
    const section = db.sections.find((s) => s.id === invitation.courseSectionId)
    const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
    const className = course ? `${course.code} ${section?.name ?? ''}` : 'your class'
    window.location.href = mailtoShare(
      `Enrolment link for ${className}`,
      enrolmentMessage(className, url, formatDate(invitation.enrolmentDeadline)),
    )
  }

  function createLinkFor(sectionId: string) {
    try {
      const invitation = update((d) => generateInvitation(d, sectionId, actor))
      toast.success('Enrolment link created', 'Copying it to your clipboard now.')
      void copyLink(invitation)
    } catch (err) {
      toast.error('Could not create link', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function rotateLink(invitation: EnrolmentInvitation) {
    if (!window.confirm('Issue a new link for this class? The current link stops working immediately.'))
      return
    try {
      const next = update((d) =>
        replaceInvitation(d, invitation.courseSectionId, actor),
      )
      toast.success('Link rotated', 'Copy and re-share it with the class.')
      void copyLink(next)
    } catch (err) {
      toast.error('Could not rotate link', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function revokeLink(invitation: EnrolmentInvitation) {
    if (!window.confirm('Revoke this enrolment link? Students will no longer be able to join.'))
      return
    try {
      void update((d) => revokeInvitation(d, invitation.id, actor, 'Revoked by administrator'))
      toast.info('Link revoked', 'Students can no longer enrol with it.')
    } catch (err) {
      toast.error('Could not revoke', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function exportRoster() {
    if (filteredRoster.length === 0) return toast.info('Nothing to export')
    downloadCsv(
      'robohub-enrolments',
      ['Student', 'University ID', 'Course', 'Class', 'Lecturer', 'Status', 'Requested', 'Decided'],
      filteredRoster.map((r) => [
        r.studentName,
        r.universityId,
        r.courseCode,
        r.sectionName,
        r.lecturerName,
        r.enrolment.status,
        formatDate(r.enrolment.requestedAt),
        r.enrolment.decidedAt ? formatDate(r.enrolment.decidedAt) : '—',
      ]),
    )
    toast.success('CSV downloaded', `${filteredRoster.length} enrolment records exported.`)
  }

  /* ---------------- Columns ---------------- */

  const pendingColumns: Column<EnrolRow>[] = [
    {
      key: 'student',
      header: 'Student',
      sortValue: (r) => r.studentName,
      render: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.studentName} className="size-9 text-xs" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{r.studentName}</p>
            <p className="truncate text-xs tabular text-muted">{r.universityId}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      sortValue: (r) => `${r.courseCode} ${r.sectionName}`,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">
            {r.courseCode} · {r.sectionName}
          </p>
          <p className="truncate text-xs text-muted">{r.lecturerName}</p>
        </div>
      ),
    },
    {
      key: 'requested',
      header: 'Requested',
      hideOnMobile: true,
      sortValue: (r) => r.enrolment.requestedAt,
      render: (r) => (
        <span className="text-sm text-muted">{formatRelative(r.enrolment.requestedAt)}</span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <span className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="success"
            onClick={() => openDecision(r, 'enrolled')}
            icon={<CheckCircle2 className="size-4" />}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => openDecision(r, 'rejected')}
            icon={<XCircle className="size-4" />}
          >
            Reject
          </Button>
        </span>
      ),
    },
  ]

  const rosterColumns: Column<EnrolRow>[] = [
    {
      key: 'student',
      header: 'Student',
      sortValue: (r) => r.studentName,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{r.studentName}</p>
          <p className="truncate text-xs tabular text-muted">{r.universityId}</p>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      sortValue: (r) => `${r.courseCode} ${r.sectionName}`,
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink">
            {r.courseCode} · {r.sectionName}
          </p>
          <p className="truncate text-xs text-muted">{r.lecturerName}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.enrolment.status,
      render: (r) => <StatusBadge status={r.enrolment.status} />,
    },
    {
      key: 'requested',
      header: 'Requested',
      hideOnMobile: true,
      sortValue: (r) => r.enrolment.requestedAt,
      render: (r) => <span className="text-muted">{formatDate(r.enrolment.requestedAt)}</span>,
    },
    {
      key: 'decided',
      header: 'Decided',
      hideOnMobile: true,
      sortValue: (r) => r.enrolment.decidedAt ?? '',
      render: (r) => (
        <span className="text-muted">
          {r.enrolment.decidedAt ? formatDate(r.enrolment.decidedAt) : '—'}
        </span>
      ),
    },
  ]

  const tabs = [
    { id: 'pending', label: 'Pending', count: pending.length, icon: <ListChecks className="size-4" /> },
    { id: 'roster', label: 'All enrolments', count: roster.length, icon: <Users className="size-4" /> },
    { id: 'links', label: 'Invitation links', count: activeInvites.length, icon: <Link2 className="size-4" /> },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Badge tone={stats.pending ? 'warning' : 'neutral'}>{stats.pending} pending</Badge>
          <Badge tone="success">{stats.enrolled} enrolled</Badge>
          <Badge tone="neutral">{stats.rejected} rejected</Badge>
          <Badge tone="brand">{stats.activeLinks} live links</Badge>
          <DemoBadge />
        </div>
        <Button variant="outline" size="sm" onClick={exportRoster} icon={<ClipboardCopy className="size-4" />}>
          Export roster CSV
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pending requests" value={stats.pending} icon={<ListChecks className="size-5" />} tone={stats.pending ? 'warning' : 'default'} hint="Waiting for a decision" />
        <StatCard label="Enrolled" value={stats.enrolled} icon={<Users className="size-5" />} tone="success" />
        <StatCard label="Live links" value={stats.activeLinks} icon={<Link2 className="size-5" />} tone="brand" hint="One per class" />
        <StatCard label="Classes without a link" value={classesWithoutLink.length} icon={<SearchX className="size-5" />} tone={classesWithoutLink.length ? 'warning' : 'default'} />
      </div>

      <Tabs items={tabs} value={tab} onChange={(id) => { setTab(id as TabId); setPage(0) }} />

      {/* ---------------- Pending ---------------- */}
      {tab === 'pending' && (
        <Card>
          <DataTable
            columns={pendingColumns}
            rows={pending}
            getRowId={(r) => r.enrolment.id}
            caption="Pending enrolment requests"
            empty={
              <EmptyState
                icon={<CheckCircle2 className="size-7" />}
                title="No requests waiting"
                description="When approval is required, student requests appear here for review — every decision is written to the audit log."
                action={
                  <Link to="/admin/sections" className="text-sm font-semibold text-brand">
                    Review class approval settings
                  </Link>
                }
              />
            }
          />
        </Card>
      )}

      {/* ---------------- Roster ---------------- */}
      {tab === 'roster' && (
        <Card>
          <TableToolbar
            search={query}
            onSearch={(v) => { setQuery(v); setPage(0) }}
            placeholder="Search student, ID or class…"
          >
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(0) }}
              aria-label="Filter by enrolment status"
              className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="enrolled">Enrolled</option>
              <option value="rejected">Rejected</option>
              <option value="suspended">Suspended</option>
              <option value="withdrawn">Withdrawn</option>
            </select>
          </TableToolbar>

          <DataTable
            columns={rosterColumns}
            rows={visible}
            getRowId={(r) => r.enrolment.id}
            caption="All enrolment records"
            empty={
              <EmptyState
                icon={<Users className="size-7" />}
                title={query || statusFilter !== 'all' ? 'No enrolments match these filters' : 'No enrolments yet'}
                description={
                  query || statusFilter !== 'all'
                    ? 'Clear the filters to see every record.'
                    : 'Share a class invitation link and students will enrol themselves.'
                }
                action={
                  query || statusFilter !== 'all' ? (
                    <Button variant="outline" onClick={() => { setQuery(''); setStatusFilter('all') }}>
                      Clear filters
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => setTab('links')}>
                      Manage links
                    </Button>
                  )
                }
              />
            }
          />

          <div className="border-t border-line">
            <Pagination
              page={safePage}
              pageCount={pageCount}
              total={filteredRoster.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </div>
        </Card>
      )}

      {/* ---------------- Links ---------------- */}
      {tab === 'links' && (
        <div className="space-y-5">
          {classesWithoutLink.length > 0 && (
            <div className="rounded-2xl border border-warning/40 bg-warning-soft px-5 py-4">
              <p className="flex items-center gap-2 text-sm font-bold text-warning">
                <Link2 className="size-4" aria-hidden="true" />
                {classesWithoutLink.length} class{classesWithoutLink.length === 1 ? '' : 'es'} have no active enrolment link
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {classesWithoutLink.slice(0, 6).map((s) => {
                  const course = db.courses.find((c) => c.id === s.courseId)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => createLinkFor(s.id)}
                      className="rounded-full border border-warning/40 bg-white px-3 py-1 text-xs font-semibold text-warning transition-colors hover:bg-warning/10"
                    >
                      {course?.code ?? 'Course'} · {s.name} — create link
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {invites.map((row) => (
              <Card key={row.invitation.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-display text-sm font-bold text-ink">
                      {row.courseCode} · {row.sectionName}
                      {row.expired ? (
                        <Badge tone="neutral">Inactive</Badge>
                      ) : (
                        <Badge tone="success">Active</Badge>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {row.lecturerName} · {row.enrolled} enrolled · created{' '}
                      {formatDate(row.invitation.createdAt)}
                    </p>
                  </div>
                  <span className="text-xs text-muted">
                    {row.expired
                      ? row.invitation.revokedAt
                        ? 'Revoked'
                        : 'Expired'
                      : `Closes ${formatRelative(row.invitation.enrolmentDeadline)}`}
                  </span>
                </div>

                <p className="mt-3 truncate rounded-lg bg-cream px-3 py-2 font-mono text-xs text-muted">
                  {enrolmentUrl(row.invitation.token)}
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => copyLink(row.invitation)} icon={<ClipboardCopy className="size-4" />}>
                    Copy link
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => shareLinks(row.invitation)} icon={<Send className="size-4" />}>
                    WhatsApp
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => emailLink(row.invitation)} icon={<Mail className="size-4" />}>
                    Email
                  </Button>
                  {!row.expired && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => rotateLink(row.invitation)} icon={<RefreshCw className="size-4" />}>
                        Rotate
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => revokeLink(row.invitation)}>
                        Revoke
                      </Button>
                    </>
                  )}
                  <Button
                    to={`/enrol/${row.invitation.token}`}
                    target="_blank"
                    rel="noreferrer"
                    size="sm"
                    variant="ghost"
                    icon={<ExternalLink className="size-4" />}
                  >
                    Preview
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {invites.length === 0 && (
            <Card className="p-6">
              <EmptyState
                icon={<Link2 className="size-7" />}
                title="No invitation links yet"
                description="Each class gets exactly one link. Create one below and share it with the class group."
              />
            </Card>
          )}

          <Card className="p-5">
            <p className="text-sm font-semibold text-ink">Create a link for a class</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              One secure link covers the whole class — students enrol themselves with their
              University ID. Rotating or revoking takes effect immediately.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {db.sections
                .filter(
                  (s) =>
                    !s.isArchived &&
                    !db.invitations.some(
                      (i) =>
                        i.courseSectionId === s.id &&
                        i.isActive &&
                        !i.revokedAt &&
                        new Date(i.expiresAt).getTime() > Date.now(),
                    ),
                )
                .slice(0, 12)
                .map((s) => {
                  const course = db.courses.find((c) => c.id === s.courseId)
                  return (
                    <Button
                      key={s.id}
                      size="sm"
                      variant="outline"
                      onClick={() => createLinkFor(s.id)}
                      icon={<Link2 className="size-4" />}
                    >
                      {course?.code ?? 'Course'} · {s.name}
                    </Button>
                  )
                })}
              {classesWithoutLink.length === 0 && (
                <p className="text-sm text-muted">Every active class already has a link.</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Decision modal */}
      <Modal
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={decision?.status === 'enrolled' ? 'Approve enrolment' : 'Reject enrolment'}
        description={decision ? `${decision.studentName} — ${decision.className}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDecision(null)}>
              Cancel
            </Button>
            <Button type="submit" form="decision-form" loading={busy}>
              {decision?.status === 'enrolled' ? 'Approve' : 'Reject'}
            </Button>
          </>
        }
      >
        <form id="decision-form" onSubmit={confirmDecision} className="space-y-4" noValidate>
          <FormError message={decisionError} />
          <Field
            label="Note (optional)"
            htmlFor="decision-note"
            hint="Stored on the record and shown in the audit trail."
          >
            <Textarea
              id="decision-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={decision?.status === 'enrolled' ? 'Prerequisite met' : 'Class is full'}
            />
          </Field>
          <p className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
            The student is notified in-app the moment you confirm, and the decision is recorded
            against your name.
          </p>
        </form>
      </Modal>
    </div>
  )
}
