import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Check,
  ClipboardList,
  Copy,
  Link2,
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
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classViewsForLecturer, rosterForSection } from '@/services/classes'
import { decideEnrolment, generateInvitation, replaceInvitation, revokeInvitation } from '@/services/enrolments'
import type { Actor } from '@/services/core'
import { enrolmentUrl } from '@/lib/links'
import { copyText, formatDate, formatDateTime, formatRelative } from '@/lib/format'

type RosterRow = ReturnType<typeof rosterForSection>[number]

export default function EnrolmentManagement() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()
  const [tab, setTab] = useState('requests')

  const actor: Actor = {
    id: session?.userId ?? 'unknown',
    role: session?.role ?? 'lecturer',
    name: session?.displayName ?? 'Lecturer',
  }

  const lecturerId = session?.lecturerId ?? ''
  const classes = useMemo(
    () => (lecturerId ? classViewsForLecturer(db, lecturerId) : []),
    [db, lecturerId],
  )
  const sectionIds = useMemo(() => classes.map((c) => c.section.id), [classes])

  const requests: RosterRow[] = useMemo(
    () =>
      sectionIds
        .flatMap((id) => rosterForSection(db, id))
        .filter((r) => r.enrolment.status === 'pending')
        .sort((a, b) => b.enrolment.requestedAt.localeCompare(a.enrolment.requestedAt)),
    [db, sectionIds],
  )

  const classOf = (sectionId: string) => classes.find((c) => c.section.id === sectionId)

  function guard(fn: () => void) {
    try {
      fn()
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  function decide(enrolmentId: string, status: 'enrolled' | 'rejected', name: string) {
    guard(() => {
      update((d) => decideEnrolment(d, enrolmentId, status, actor))
      toast.success(
        status === 'enrolled' ? `${name} approved` : `${name} declined`,
        status === 'enrolled' ? 'They can now attend sessions.' : 'The student was notified.',
      )
    })
  }

  async function copyLink(token: string) {
    const ok = await copyText(enrolmentUrl(token))
    if (ok) toast.success('Enrolment link copied')
    else toast.error('Could not copy', 'Copy it from the class page instead.')
  }

  const requestColumns: Column<RosterRow>[] = [
    {
      key: 'student',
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
      key: 'class',
      header: 'Class',
      sortValue: (r) => r.enrolment.courseSectionId,
      render: (r) => {
        const view = classOf(r.enrolment.courseSectionId)
        return view ? (
          <span>
            <span className="font-semibold text-ink">{view.course.code}</span>{' '}
            <span className="text-muted">{view.section.name}</span>
          </span>
        ) : (
          <span className="text-muted">—</span>
        )
      },
    },
    {
      key: 'requested',
      header: 'Requested',
      sortValue: (r) => r.enrolment.requestedAt,
      hideOnMobile: true,
      render: (r) => (
        <div>
          <p className="text-ink">{formatDate(r.enrolment.requestedAt)}</p>
          <p className="text-xs text-muted">{formatDateTime(r.enrolment.requestedAt)}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.enrolment.status} />,
    },
    {
      key: 'actions',
      header: 'Decision',
      align: 'right',
      render: (r) => (
        <span className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="success"
            onClick={() => decide(r.enrolment.id, 'enrolled', r.student.fullName)}
            icon={<Check className="size-4" />}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => decide(r.enrolment.id, 'rejected', r.student.fullName)}
            icon={<X className="size-4" />}
          >
            Decline
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Requests awaiting review"
          value={requests.length}
          icon={<ClipboardList className="size-5" />}
          tone={requests.length ? 'warning' : 'default'}
        />
        <StatCard label="Classes with a live link" value={classes.filter((c) => c.invitation).length} icon={<Link2 className="size-5" />} tone="brand" />
        <StatCard label="Students enrolled" value={classes.reduce((n, c) => n + c.enrolledCount, 0)} icon={<Users className="size-5" />} />
      </div>

      <Tabs
        items={[
          { id: 'requests', label: 'Requests', count: requests.length, icon: <ClipboardList className="size-4" /> },
          { id: 'links', label: 'Enrolment links', count: classes.length, icon: <Link2 className="size-4" /> },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'requests' && (
        <Card>
          <CardHeader
            title="Pending enrolment requests"
            description="Approval is only required for classes that have it switched on"
          />
          <DataTable
            columns={requestColumns}
            rows={requests}
            getRowId={(r) => r.enrolment.id}
            caption="Pending enrolment requests"
            empty={
              <EmptyState
                icon={<Check className="size-7" />}
                title="Nothing waiting for review"
                description="New enrolment requests will appear here the moment students submit them."
                action={
                  <Link to="/lecturer/classes" className="text-sm font-semibold text-brand">
                    View all classes
                  </Link>
                }
              />
            }
          />
        </Card>
      )}

      {tab === 'links' && (
        <div className="grid gap-4 lg:grid-cols-2">
          {classes.length === 0 && (
            <Card className="lg:col-span-2">
              <EmptyState
                icon={<Users className="size-7" />}
                title="No classes assigned"
                description="Enrolment links are created per class. Once you are assigned a class it appears here."
              />
            </Card>
          )}

          {classes.map((c, i) => {
            const inv = c.invitation
            return (
              <motion.div
                key={c.section.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.05, 0.25), duration: 0.35 }}
              >
                <Card>
                  <CardHeader
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone="brand">{c.course.code}</Badge>
                        <span>{c.section.name}</span>
                      </span>
                    }
                    description={`${c.classroom.code} · ${c.enrolledCount} enrolled · ${c.pendingCount} pending`}
                    actions={inv ? <StatusBadge status="active" /> : <Badge tone="neutral">No link</Badge>}
                  />
                  <CardBody className="space-y-4">
                    {inv ? (
                      <>
                        <div className="rounded-xl border border-line bg-cream-light p-3.5">
                          <p className="truncate font-mono text-xs text-ink">{enrolmentUrl(inv.token)}</p>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
                          <span>Closes {formatDate(inv.enrolmentDeadline)} · {formatRelative(inv.enrolmentDeadline)}</span>
                          <span className="tabular">Opened {inv.viewCount}×</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => copyLink(inv.token)} icon={<Copy className="size-4" />}>
                            Copy
                          </Button>
                          <Button
                            to={`/lecturer/classes/${c.section.id}`}
                            size="sm"
                            variant="outline"
                            icon={<ClipboardList className="size-4" />}
                          >
                            Manage
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              guard(() => {
                                update((d) => replaceInvitation(d, c.section.id, actor, 30))
                                toast.info('Link replaced', 'The old link no longer works.')
                              })
                            }
                            icon={<RefreshCw className="size-4" />}
                          >
                            Replace
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => {
                              if (!window.confirm('Revoke this enrolment link?')) return
                              guard(() => {
                                update((d) => revokeInvitation(d, inv.id, actor, 'Revoked by lecturer'))
                                toast.info('Link revoked')
                              })
                            }}
                            icon={<Trash2 className="size-4" />}
                          >
                            Revoke
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm leading-relaxed text-muted">
                          No active link. Create one secure link for the whole class.
                        </p>
                        <Button
                          size="sm"
                          icon={<Link2 className="size-4" />}
                          onClick={() =>
                            guard(() => {
                              update((d) => generateInvitation(d, c.section.id, actor, 30))
                              toast.success('Enrolment link created', 'Share it with your class.')
                            })
                          }
                        >
                          Generate
                        </Button>
                      </div>
                    )}
                  </CardBody>
                </Card>
              </motion.div>
            )
          })}
        </div>
      )}
    </div>
  )
}
