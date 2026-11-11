import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  CalendarDays,
  ClipboardList,
  LogOut,
  QrCode,
  UserPlus,
} from 'lucide-react'
import { Card, CardBody } from '@/components/ui/Card'
import { EmptyState, StatCard } from '@/components/ui/Feedback'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { TableToolbar } from '@/components/ui/Table'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { studentClassViews } from '@/services/classes'
import { decideEnrolment } from '@/services/enrolments'
import { DAY_NAMES, formatPercent } from '@/lib/format'
import type { StudentClassView } from '@/store/types'

const ease = [0.22, 1, 0.36, 1] as const

export default function StudentClasses() {
  const { session } = useAuth()
  const { db, update } = useStore()
  const toast = useToast()
  const [query, setQuery] = useState('')

  const studentId = session?.studentId ?? ''
  const classes = useMemo(
    () => (studentId ? studentClassViews(db, studentId) : []),
    [db, studentId],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return classes
    return classes.filter((c) =>
      [c.course.code, c.course.title, c.section.name, c.lecturer.fullName, c.classroom.code]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  }, [classes, query])

  const enrolled = classes.filter((c) => c.enrolment.status === 'enrolled')
  const rate = enrolled.length
    ? Math.round(enrolled.reduce((n, c) => n + c.attendanceRate, 0) / enrolled.length)
    : 0

  function leave(c: StudentClassView) {
    const label = `${c.course.code} ${c.section.name}`
    if (!window.confirm(`Leave ${label}? Your lecturer will need to approve a new request before you can attend again.`)) return
    try {
      update((d) =>
        decideEnrolment(d, c.enrolment.id, 'withdrawn', {
          id: session?.userId ?? 'student',
          role: 'student',
          name: session?.displayName ?? 'Student',
        }, 'Withdrawn by the student'),
      )
      toast.info('You left the class', `${label} is no longer in your list.`)
    } catch (err) {
      toast.error('Could not leave', err instanceof Error ? err.message : 'Unexpected error.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Enrolled classes" value={enrolled.length} icon={<ClipboardList className="size-5" />} tone="brand" />
        <StatCard label="Average attendance" value={rate} suffix="%" icon={<QrCode className="size-5" />} tone={rate >= 75 ? 'success' : 'warning'} />
        <StatCard
          label="Requests pending"
          value={classes.filter((c) => c.enrolment.status === 'pending').length}
          icon={<UserPlus className="size-5" />}
          tone={classes.some((c) => c.enrolment.status === 'pending') ? 'warning' : 'default'}
        />
      </div>

      <Card>
        <TableToolbar search={query} onSearch={setQuery} placeholder="Search my classes…" />
        <CardBody>
          {filtered.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-7" />}
              title={query ? 'No classes match that search' : 'You are not enrolled in any class'}
              description={
                query
                  ? 'Try a course code such as “ROB 201”.'
                  : 'Ask your lecturer for the class enrolment link and join in one step.'
              }
              action={
                query ? (
                  <Button variant="outline" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                ) : (
                  <Button to="/student/join" icon={<UserPlus className="size-4" />}>
                    Join a class
                  </Button>
                )
              }
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filtered.map((c, i) => (
                <motion.article
                  key={c.enrolment.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.05, 0.3), duration: 0.4, ease }}
                  className="rounded-2xl border border-line bg-cream-light p-5 transition-colors hover:border-brand/35"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap gap-2">
                        <Badge tone="brand">{c.course.code}</Badge>
                        <Badge tone="neutral">{c.section.name}</Badge>
                        <StatusBadge status={c.enrolment.status} />
                      </div>
                      <h3 className="mt-3 font-display text-lg font-extrabold leading-snug text-ink">
                        {c.course.title}
                      </h3>
                      <p className="mt-1 text-sm text-muted">
                        {c.lecturer.fullName} · {c.classroom.code}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-2xl font-extrabold tabular text-brand">
                        {c.totalSessions ? formatPercent(c.attendanceRate) : '—'}
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                        attendance
                      </p>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-2 border-y border-line py-3 text-center">
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Attended</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.attended}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Missed</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.missed}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-bold uppercase tracking-wide text-muted">Run</dt>
                      <dd className="font-display text-base font-extrabold tabular text-ink">{c.totalSessions}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex items-start gap-2 text-xs text-muted">
                    <CalendarDays className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden="true" />
                    <span>
                      {c.section.schedule.length
                        ? c.section.schedule
                            .map((s) => `${DAY_NAMES[s.day]} ${s.startTime}–${s.endTime}`)
                            .join(' · ')
                        : 'No fixed schedule published'}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      to="/student/history"
                      className="flex-1"
                      variant="outline"
                      size="sm"
                      block
                      icon={<QrCode className="size-4" />}
                    >
                      History
                    </Button>
                    {c.enrolment.status === 'enrolled' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => leave(c)}
                        icon={<LogOut className="size-4" />}
                      >
                        Leave
                      </Button>
                    )}
                  </div>

                  {c.enrolment.status === 'pending' && (
                    <p className="mt-3 text-xs text-warning">
                      Waiting for lecturer approval — you cannot attend sessions yet.
                    </p>
                  )}
                </motion.article>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
