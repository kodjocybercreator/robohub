import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  CalendarDays,
  ClipboardList,
  Copy,
  Hash,
  Pencil,
  PlayCircle,
  Plus,
  Users,
} from 'lucide-react'
import { TableToolbar } from '@/components/ui/Table'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardBody } from '@/components/ui/Card'
import { ClassFormModal } from '@/components/classes/ClassFormModal'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { classViewsForLecturer } from '@/services/classes'
import { enrolmentUrl, enrolmentMessage } from '@/lib/links'
import { copyText, DAY_NAMES, formatPercent, formatRelative } from '@/lib/format'
import type { CourseSection } from '@/store/types'

const ease = [0.22, 1, 0.36, 1] as const

export default function MyClasses() {
  const { session, can } = useAuth()
  const { db } = useStore()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<CourseSection | null>(null)

  const lecturerId = session?.lecturerId ?? ''
  const canEdit = can('lecturer.classes.edit')
  const calendarReady = Boolean(
    db.academicYears.some((y) => y.isCurrent) && db.semesters.some((s) => s.isCurrent),
  )

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(section: CourseSection) {
    setEditing(section)
    setFormOpen(true)
  }

  const classes = useMemo(
    () => (lecturerId ? classViewsForLecturer(db, lecturerId) : []),
    [db, lecturerId],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return classes
    return classes.filter((c) =>
      [c.course.code, c.course.title, c.section.name, c.classroom.code, c.lecturer.fullName]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  }, [classes, query])

  const totals = useMemo(
    () => ({
      students: classes.reduce((n, c) => n + c.enrolledCount, 0),
      pending: classes.reduce((n, c) => n + c.pendingCount, 0),
      rate: classes.length
        ? Math.round(classes.reduce((n, c) => n + c.attendanceRate, 0) / classes.length)
        : 0,
    }),
    [classes],
  )

  async function copyLink(className: string, token: string, deadline: string) {
    const ok = await copyText(enrolmentMessage(className, enrolmentUrl(token), deadline))
    if (ok) toast.success('Enrolment link copied', 'Paste it into your class group.')
    else toast.error('Could not copy', 'Copy the link manually from the class page.')
  }

  return (
    <div className="space-y-6">
      {!calendarReady && canEdit && (
        <div className="rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning">
          Your institution has no current academic term yet. An administrator must set it before
          classes can be added.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm leading-relaxed text-muted">
          Create and manage the classes you teach — add as many as you need, and change their
          details, room or timetable any time.
        </p>
        <div className="flex items-center gap-2">
          {canEdit && (
            <Button
              onClick={openCreate}
              disabled={!calendarReady}
              icon={<Plus className="size-4" />}
            >
              Add class
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total students" value={totals.students} icon={<Users className="size-5" />} tone="brand" />
        <StatCard
          label="Pending requests"
          value={totals.pending}
          icon={<ClipboardList className="size-5" />}
          tone={totals.pending ? 'warning' : 'default'}
        />
        <StatCard label="Average attendance" value={totals.rate} suffix="%" icon={<Hash className="size-5" />} tone={totals.rate >= 75 ? 'success' : 'warning'} />
      </div>

      <Card>
        <TableToolbar search={query} onSearch={setQuery} placeholder="Search by code, title, room…" />
        <CardBody>
          {filtered.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-7" />}
              title={query ? 'No classes match that search' : 'No classes assigned'}
              description={
                query
                  ? 'Try a course code such as “ROB 201”, or clear the search.'
                  : canEdit
                    ? 'Add your first class to get a roster, timetable and enrolment link.'
                    : 'An administrator can assign you to a class section.'
              }
              action={
                query ? (
                  <Button variant="outline" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                ) : canEdit && calendarReady ? (
                  <Button onClick={openCreate} icon={<Plus className="size-4" />}>
                    Add your first class
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filtered.map((c, i) => (
                <motion.article
                  key={c.section.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.05, 0.3), duration: 0.4, ease }}
                  className="group relative overflow-hidden rounded-2xl border border-line bg-cream-light p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/35 hover:shadow-lift"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="brand">{c.course.code}</Badge>
                        <Badge tone="neutral">{c.section.name}</Badge>
                        {c.section.requiresApproval && <Badge tone="warning">Approval on</Badge>}
                      </div>
                      <h3 className="mt-3 font-display text-lg font-extrabold leading-snug text-ink">
                        {c.course.title}
                      </h3>
                      <p className="mt-1 text-sm text-muted">{c.classroom.name} · {c.classroom.code}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-2xl font-extrabold tabular text-brand">
                        {formatPercent(c.attendanceRate)}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                        attendance
                      </p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-2 border-y border-line py-3 text-center">
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Enrolled</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.enrolledCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Sessions</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.totalSessions}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Pending</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.pendingCount}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex items-center gap-2 text-xs text-muted">
                    <CalendarDays className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                    {c.section.schedule.length ? (
                      <span>
                        {c.section.schedule
                          .map((s) => `${DAY_NAMES[s.day]} ${s.startTime}–${s.endTime}`)
                          .join(' · ')}
                      </span>
                    ) : (
                      <span>No fixed schedule set</span>
                    )}
                  </div>

                  {c.nextClassAt && (
                    <p className="mt-1.5 text-xs text-muted">
                      Next: {formatRelative(c.nextClassAt)}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      to={`/lecturer/classes/${c.section.id}`}
                      className="flex-1"
                      variant="outline"
                      size="sm"
                      block
                      icon={<Users className="size-4" />}
                    >
                      Roster
                    </Button>
                    <Button
                      to="/lecturer/start"
                      className="flex-1"
                      size="sm"
                      block
                      icon={<PlayCircle className="size-4" />}
                    >
                      Start
                    </Button>
                    {canEdit && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${c.course.code} ${c.section.name}`}
                        title="Edit this class"
                        onClick={() => openEdit(c.section)}
                        icon={<Pencil className="size-4" />}
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Copy enrolment link for ${c.course.code} ${c.section.name}`}
                      onClick={() =>
                        copyLink(
                          `${c.course.code} ${c.section.name}`,
                          c.invitation?.token ?? '',
                          c.invitation?.enrolmentDeadline ?? '',
                        )
                      }
                      disabled={!c.invitation}
                      icon={<Copy className="size-4" />}
                    />
                  </div>

                  {c.invitation ? (
                    <p className="mt-2.5 truncate text-[11px] text-muted">
                      Enrolment link active until {formatRelative(c.invitation.enrolmentDeadline)} ·
                      opened {c.invitation.viewCount}×
                    </p>
                  ) : (
                    <p className="mt-2.5 text-[11px] text-muted">
                      No enrolment link yet — create one on the class page.
                    </p>
                  )}

                  <span
                    className="absolute inset-x-0 bottom-0 h-1 origin-left scale-x-0 bg-brand transition-transform duration-300 group-hover:scale-x-100"
                    aria-hidden="true"
                  />
                </motion.article>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <p className="text-center text-xs text-muted">
        Enrolment uses one link per class — share it with the whole group.{' '}
        <Link to="/lecturer/enrolments" className="font-semibold text-brand hover:text-brand-deep">
          Manage enrolment <ArrowRight className="inline size-3" />
        </Link>
      </p>

      <ClassFormModal
        open={formOpen}
        section={editing}
        lecturerId={lecturerId}
        onClose={() => setFormOpen(false)}
      />
    </div>
  )
}
