import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  Link2,
  QrCode,
  UserPlus,
} from 'lucide-react'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input } from '@/components/ui/Form'
import { EmptyState } from '@/components/ui/Feedback'
import { useAuth } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { resolveInvitation } from '@/services/enrolments'
import { studentClassViews } from '@/services/classes'
import { formatDate, formatRelative, DAY_NAMES } from '@/lib/format'
import type { EnrolmentInvitation, CourseSection } from '@/store/types'

const ease = [0.22, 1, 0.36, 1] as const

/**
 * Pull an enrolment token out of whatever the lecturer handed over — a full
 * URL, a URL with a query string, or the bare token itself.
 */
function extractToken(raw: string): string {
  const value = raw.trim()
  if (!value) return ''

  const inPath = value.match(/\/enrol\/([A-Za-z0-9_-]{8,})/)
  if (inPath) return inPath[1]

  const inQuery = value.match(/[?&]token=([A-Za-z0-9_-]{8,})/)
  if (inQuery) return inQuery[1]

  // A bare token contains no whitespace, slashes or query characters.
  if (!/[\s/?#=&]/.test(value) && value.length >= 8) return value

  return ''
}

/**
 * Student-side entry point for class enrolment.
 *
 * The link itself is the credential, so this screen never asks for money,
 * passwords or personal details — it only resolves the token and hands the
 * student to the real enrolment flow.
 */
export default function JoinClass() {
  const { db } = useStore()
  const { session } = useAuth()
  const navigate = useNavigate()

  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [resolved, setResolved] = useState<{
    invitation: EnrolmentInvitation
    section: CourseSection
    token: string
  } | null>(null)

  const classes = useMemo(
    () => (session?.studentId ? studentClassViews(db, session.studentId) : []),
    [db, session],
  )

  const alreadyIn = useMemo(() => {
    if (!resolved) return null
    return (
      classes.find((c) => c.section.id === resolved.section.id)?.enrolment ?? null
    )
  }, [classes, resolved])

  function validate(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    const token = extractToken(input)
    if (!token) {
      setError(
        'That does not look like an enrolment link. Paste the full address your lecturer shared, for example https://…/enrol/abc123.',
      )
      setResolved(null)
      return
    }

    try {
      const { invitation, sectionId } = resolveInvitation(db, token)
      const section = db.sections.find((s) => s.id === sectionId)
      if (!section) {
        setError('That class no longer exists. Ask your lecturer for a new link.')
        setResolved(null)
        return
      }
      setResolved({ invitation, section, token })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This enrolment link is not valid.')
      setResolved(null)
    }
  }

  function proceed() {
    if (!resolved) return
    navigate(`/enrol/${resolved.token}`)
  }

  const section = resolved?.section
  const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
  const lecturer = section ? db.lecturers.find((l) => l.id === section.lecturerId) : undefined
  const classroom = section ? db.classrooms.find((c) => c.id === section.classroomId) : undefined

  const currentClasses = classes.filter((c) => c.enrolment.status === 'enrolled')

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Join a class"
          description="Paste the enrolment link your lecturer shared with the class"
          actions={
            <span className="rounded-lg bg-brand-soft p-2 text-brand" aria-hidden="true">
              <Link2 className="size-5" />
            </span>
          }
        />
        <CardBody>
          <form onSubmit={validate} className="space-y-4" noValidate>
            <FormError message={error} />

            <Field
              label="Enrolment link or code"
              htmlFor="join-link"
              hint="One link covers the whole class — you only need it once per class."
            >
              <Input
                id="join-link"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value)
                  setError('')
                }}
                placeholder="https://your-app/enrol/… or paste the code"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
              />
            </Field>

            <div className="flex flex-wrap gap-2">
              <Button type="submit" icon={<Link2 className="size-4" />}>
                Check link
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setInput('')
                  setError('')
                  setResolved(null)
                }}
                disabled={!input && !resolved}
              >
                Clear
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      {/* Resolved class preview */}
      {resolved && section && course && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease }}
        >
          <Card>
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{course.code}</Badge>
                  <span>{section.name}</span>
                  <StatusBadge
                    status={
                      new Date(resolved.invitation.enrolmentDeadline).getTime() < Date.now()
                        ? 'expired'
                        : 'active'
                    }
                  />
                </span>
              }
              description={course.title}
            />
            <CardBody className="space-y-5">
              <dl className="grid gap-3 sm:grid-cols-2">
                <Fact icon={<GraduationCap className="size-4" />} label="Lecturer" value={lecturer?.fullName ?? '—'} />
                <Fact icon={<ClipboardList className="size-4" />} label="Classroom" value={classroom ? `${classroom.code} · ${classroom.name}` : '—'} />
                <Fact
                  icon={<CalendarDays className="size-4" />}
                  label="Meets"
                  value={
                    section.schedule.length
                      ? section.schedule
                          .map((s) => `${DAY_NAMES[s.day].slice(0, 3)} ${s.startTime}–${s.endTime}`)
                          .join(', ')
                      : 'No fixed schedule published'
                  }
                />
                <Fact
                  icon={<CalendarDays className="size-4" />}
                  label="Enrolment closes"
                  value={`${formatDate(resolved.invitation.enrolmentDeadline)} · ${formatRelative(resolved.invitation.enrolmentDeadline)}`}
                />
              </dl>

              {(section.requiresApproval || db.settings.requiresEnrolmentApproval) && (
                <div className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning">
                  This class needs lecturer approval. Your request will be reviewed before you
                  can attend a session.
                </div>
              )}

              {alreadyIn ? (
                <div className="rounded-xl border border-success/30 bg-success-soft px-4 py-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-success">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    {alreadyIn.status === 'enrolled'
                      ? `You are already enrolled in ${course.code} ${section.name}.`
                      : `Your enrolment status for this class is ${alreadyIn.status}.`}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link to="/student/classes">
                      <Button size="sm" variant="outline">
                        Open my classes
                      </Button>
                    </Link>
                    <Link to="/student/history">
                      <Button size="sm" variant="ghost" icon={<QrCode className="size-4" />}>
                        Attendance history
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button size="lg" onClick={proceed} iconRight={<ArrowRight className="size-5" />}>
                    Continue to enrolment
                  </Button>
                  <Button variant="outline" size="lg" onClick={() => setResolved(null)}>
                    Use another link
                  </Button>
                </div>
              )}

              <p className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                On the next step you confirm your University ID and full name. No password is
                required to join a class.
              </p>
            </CardBody>
          </Card>
        </motion.div>
      )}

      {/* Invalid token state — shown only after a failed attempt */}
      {!resolved && error && (
        <Card>
          <CardBody>
            <EmptyState
              icon={<AlertTriangle className="size-7" />}
              title="We could not use that link"
              description="Check that you copied the whole address, or ask your lecturer to share the link again."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/support">
                    <Button variant="outline" icon={<ClipboardList className="size-4" />}>
                      Help centre
                    </Button>
                  </Link>
                  <Link to="/student/classes">
                    <Button variant="ghost">View my classes</Button>
                  </Link>
                </div>
              }
            />
          </CardBody>
        </Card>
      )}

      {/* Current enrolments */}
      <Card>
        <CardHeader
          title="Your current classes"
          description="Already-enrolled classes appear here so you do not join twice"
          actions={
            <Link
              to="/student/classes"
              className="text-sm font-semibold text-brand hover:text-brand-deep"
            >
              Manage
            </Link>
          }
        />
        <CardBody className="space-y-2.5">
          {currentClasses.length === 0 ? (
            <EmptyState
              icon={<UserPlus className="size-7" />}
              title="You have not joined a class yet"
              description="Ask your lecturer for the class enrolment link, then paste it above."
            />
          ) : (
            currentClasses.map((c) => (
              <div
                key={c.enrolment.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-cream-light px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-ink">
                    {c.course.code} · {c.section.name}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {c.course.title} · {c.lecturer.fullName}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={c.enrolment.status} />
                  <span className="text-xs tabular text-muted">
                    {c.attended}/{c.totalSessions} attended
                  </span>
                </div>
              </div>
            ))
          )}
        </CardBody>
      </Card>
    </div>
  )
}

function Fact({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="rounded-xl border border-line bg-paper p-3.5">
      <dt className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted">
        <span className="text-brand" aria-hidden="true">
          {icon}
        </span>
        {label}
      </dt>
      <dd className="mt-1.5 text-sm font-medium leading-snug text-ink">{value}</dd>
    </div>
  )
}
