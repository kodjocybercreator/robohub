import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  UserPlus,
} from 'lucide-react'
import { Logo } from '@/components/ui/Logo'
import { Button } from '@/components/ui/Button'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Field, FormError, Input } from '@/components/ui/Form'
import { DemoBadge } from '@/components/ui/DemoBadge'
import { useStore } from '@/store/StoreProvider'
import { useAuth } from '@/store/AuthProvider'
import { useToast } from '@/components/ui/Toast'
import { resolveInvitation, enrolStudent } from '@/services/enrolments'
import { ServiceError } from '@/services/core'
import { formatDate, formatRelative, DAY_NAMES } from '@/lib/format'
import { images, imageAlt } from '@/data/images'

/**
 * Public enrolment page reached from a class invitation link.
 *
 * One link covers a whole class. The page reveals no personal data — only
 * the class summary — until a student confirms their university identity.
 */
export default function EnrolPage() {
  const { token = '' } = useParams()
  const { db, update } = useStore()
  const { session } = useAuth()
  const toast = useToast()

  const [resolved] = useState(() => {
    try {
      return resolveInvitation(db, token)
    } catch {
      return null
    }
  })
  const [universityId, setUniversityId] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ status: string; message: string } | null>(null)
  const counted = useRef(false)

  // Count the visit once per mount.
  useEffect(() => {
    if (!resolved || counted.current) return
    counted.current = true
    update((d) => {
      const inv = d.invitations.find((i) => i.id === resolved.invitation.id)
      if (inv) inv.viewCount += 1
    })
  }, [resolved, update])

  const section = resolved ? db.sections.find((s) => s.id === resolved.sectionId) : undefined
  const course = section ? db.courses.find((c) => c.id === section.courseId) : undefined
  const lecturer = section ? db.lecturers.find((l) => l.id === section.lecturerId) : undefined
  const classroom = section ? db.classrooms.find((c) => c.id === section.classroomId) : undefined
  const year = resolved ? db.academicYears.find((y) => y.id === resolved.invitation.academicYearId) : undefined
  const semester = resolved ? db.semesters.find((s) => s.id === resolved.invitation.semesterId) : undefined

  const existing = useMemo(() => {
    if (!section || !session?.studentId) return null
    return (
      db.enrolments.find(
        (e) => e.courseSectionId === section.id && e.studentId === session.studentId,
      ) ?? null
    )
  }, [db, section, session])

  async function joinWithIdentity(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = update((d) => {
        const student = d.students.find(
          (s) => s.universityId.toUpperCase() === universityId.trim().toUpperCase(),
        )
        if (!student) throw new ServiceError('We could not find that university ID.')
        if (fullName.trim().toLowerCase() !== student.fullName.toLowerCase()) {
          throw new ServiceError('The full name does not match the university record.')
        }
        return enrolStudent(d, token, student.id, {
          id: student.userId ?? student.id,
          role: 'student',
          name: student.fullName,
        })
      })
      setDone({ status: result.status, message: result.message })
      toast.success('Enrolment submitted', result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrolment failed.')
    } finally {
      setBusy(false)
    }
  }

  async function joinAsSignedIn() {
    if (!session?.studentId || !section) return
    setError('')
    setBusy(true)
    try {
      const result = update((d) =>
        enrolStudent(d, token, session.studentId!, {
          id: session.userId,
          role: session.role,
          name: session.displayName,
        }),
      )
      setDone({ status: result.status, message: result.message })
      toast.success('Enrolment submitted', result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrolment failed.')
    } finally {
      setBusy(false)
    }
  }

  /* ---------------- Invalid link ---------------- */
  if (!resolved || !section || !course) {
    return (
      <Shell>
        <div className="text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
            <ClipboardList className="size-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-extrabold text-ink">
            This enrolment link isn't valid
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
            The link may have been revoked, replaced or expired. Ask your lecturer for a current
            enrolment link for the class.
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              to="/student/login"
              className="rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-charcoal"
            >
              Student portal
            </Link>
            <Link
              to="/support"
              className="rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
            >
              Visit help centre
            </Link>
          </div>
        </div>
      </Shell>
    )
  }

  /* ---------------- Confirmed ---------------- */
  if (done) {
    const approved = done.status === 'enrolled'
    return (
      <Shell>
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="text-center"
        >
          <div
            className={`mx-auto flex size-16 items-center justify-center rounded-2xl ${
              approved ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'
            }`}
          >
            <CheckCircle2 className="size-8" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-extrabold text-ink">
            {approved ? 'You are enrolled' : 'Request submitted'}
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
            {done.message}
          </p>
          <p className="mt-4 text-sm font-semibold text-ink">
            {course.code} — {course.title} · {section.name}
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              to="/student"
              className="rounded-lg bg-brand px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-deep"
            >
              Open my dashboard
            </Link>
            <Link
              to="/student/login"
              className="rounded-lg border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-ink"
            >
              Sign in
            </Link>
          </div>
        </motion.div>
      </Shell>
    )
  }

  const deadlinePassed = new Date(resolved.invitation.enrolmentDeadline).getTime() < Date.now()
  const requiresApproval = section.requiresApproval || db.settings.requiresEnrolmentApproval

  return (
    <Shell>
      <div className="text-left">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{course.code}</Badge>
          <StatusBadge status={deadlinePassed ? 'expired' : 'active'} />
          <DemoBadge />
        </div>

        <h1 className="mt-4 font-display text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
          Join {course.title}
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          {section.name} · {lecturer?.fullName} · {classroom?.code}
        </p>

        {/* Class summary — no personal data is exposed here. */}
        <dl className="mt-6 grid gap-3 sm:grid-cols-2">
          <Summary icon={<GraduationCap className="size-4" />} label="Course" value={`${course.code} · ${course.title}`} />
          <Summary
            icon={<CalendarDays className="size-4" />}
            label="Meets"
            value={
              section.schedule.length
                ? section.schedule
                    .map((s) => `${DAY_NAMES[s.day].slice(0, 3)} ${s.startTime}–${s.endTime}`)
                    .join(', ')
                : 'No fixed schedule'
            }
          />
          <Summary icon={<ClipboardList className="size-4" />} label="Academic term" value={`${year?.name ?? '—'} · ${semester?.name ?? '—'}`} />
          <Summary icon={<CalendarDays className="size-4" />} label="Enrolment closes" value={`${formatDate(resolved.invitation.enrolmentDeadline)} (${formatRelative(resolved.invitation.enrolmentDeadline)})`} />
        </dl>

        {requiresApproval && (
          <div className="mt-5 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning">
            This class requires lecturer approval. Your request will be reviewed before you can
            join attendance sessions.
          </div>
        )}

        {/* Already enrolled */}
        {existing && (
          <div className="mt-6 rounded-xl border border-success/30 bg-success-soft px-4 py-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-success">
              <CheckCircle2 className="size-4" aria-hidden="true" />
              {existing.status === 'enrolled'
                ? 'You are already enrolled in this class.'
                : `Your enrolment status is ${existing.status}.`}
            </p>
            <Link
              to="/student/classes"
              className="mt-3 inline-block text-sm font-semibold text-brand hover:text-brand-deep"
            >
              Open my classes →
            </Link>
          </div>
        )}

        {/* Actions */}
        {!existing && (
          <div className="mt-6">
            <FormError message={error} className="mb-4" />

            {deadlinePassed ? (
              <div className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                The enrolment deadline for this class has passed. Contact your lecturer.
              </div>
            ) : session?.studentId ? (
              <div className="space-y-3">
                <p className="text-sm text-muted">
                  You are signed in as{' '}
                  <span className="font-semibold text-ink">{session.displayName}</span>.
                </p>
                <Button
                  onClick={joinAsSignedIn}
                  loading={busy}
                  size="lg"
                  block
                  icon={<UserPlus className="size-4" />}
                >
                  Join this class
                </Button>
              </div>
            ) : (
              <form onSubmit={joinWithIdentity} className="space-y-4" noValidate>
                <p className="text-sm leading-relaxed text-muted">
                  Confirm your university identity to join. Your details must match the student
                  record exactly.
                </p>

                <Field label="University ID" htmlFor="e-sid" required>
                  <Input
                    id="e-sid"
                    value={universityId}
                    onChange={(e) => setUniversityId(e.target.value)}
                    placeholder="RH/CSC/2023/001"
                    autoComplete="username"
                    required
                    className="uppercase"
                  />
                </Field>

                <Field label="Full name" htmlFor="e-name" required hint="Exactly as on your record">
                  <Input
                    id="e-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Kwesi Nkrumah"
                    autoComplete="name"
                    required
                  />
                </Field>

                <Button
                  type="submit"
                  loading={busy}
                  size="lg"
                  block
                  icon={<UserPlus className="size-4" />}
                >
                  {requiresApproval ? 'Request to join' : 'Join this class'}
                </Button>

                <p className="text-center text-sm text-muted">
                  Already activated?{' '}
                  <Link to="/student/login" className="font-semibold text-brand hover:text-brand-deep">
                    Sign in instead
                  </Link>
                </p>
              </form>
            )}
          </div>
        )}
      </div>
    </Shell>
  )
}

function Summary({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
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

/** Centred public shell with the brand header. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-cream-light">
      <div
        className="absolute inset-x-0 top-0 h-56 bg-ink"
        aria-hidden="true"
        style={{
          backgroundImage: `linear-gradient(to bottom, rgba(17,17,17,0.94), rgba(17,17,17,0.98)), url(${images.studentCampusLaptop})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
      <header className="relative z-10 flex h-20 items-center px-5 sm:px-8">
        <Link to="/" aria-label="ROBOHUB home">
          <Logo variant="dark" size="sm" />
        </Link>
      </header>

      <main className="relative z-10 mx-auto -mt-16 w-full max-w-2xl px-4 pb-16 sm:px-6">
        <div className="rounded-2xl border border-line bg-paper p-5 shadow-pop sm:p-7">{children}</div>
        <p className="mt-6 text-center text-xs text-muted">
          <span className="sr-only">Photograph: </span>
          <span className="sr-only">{imageAlt.studentCampusLaptop}</span>
          ROBOHUB Attendance System · Developed by Team ROBOHUB
        </p>
      </main>
    </div>
  )
}
