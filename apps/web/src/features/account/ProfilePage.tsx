import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { Badge, StatusBadge } from '@/components/ui/Badge'
import { Avatar } from '@/components/ui/Feedback'
import { Field, FormError, Input } from '@/components/ui/Form'
import { useAuth, useCurrentUser } from '@/store/AuthProvider'
import { useStore } from '@/store/StoreProvider'
import { useToast } from '@/components/ui/Toast'
import { uid } from '@/store/db'
import { createSecret, verifySecret } from '@/store/credentials'
import {
  deleteFaceTemplate,
  faceEnrolmentFor,
  isFaceEnrolled,
} from '@/services/biometrics'
import type { Role } from '@/store/types'
import { isFaceScanAvailable } from '@/lib/hardware'

/**
 * Shared account screen for every role.
 *
 * Staff change a password; students change a PIN. Both actions are
 * audit-logged so credential changes are traceable.
 */
export default function ProfilePage() {
  const { session } = useAuth()
  const { user, student, lecturer } = useCurrentUser()
  const { db, update, resetData } = useStore()
  const toast = useToast()

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const isStudent = session?.role === 'student'
  const roleLabel: Record<Role, string> = {
    super_admin: 'Super administrator',
    admin: 'Administrator',
    lecturer: 'Lecturer',
    student: 'Student',
  }

  const institution = useMemo(
    () =>
      db.settings.institutionName ||
      'Institution not configured yet — an administrator can add it in settings.',
    [db.settings.institutionName],
  )

  const faceEnrolment = student ? faceEnrolmentFor(db, student.id) : null
  const enrolled = student ? isFaceEnrolled(db, student.id) : false

  async function changeCredential(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!session) return
    if (next.length < 4) return setError(isStudent ? 'Choose a PIN of at least 4 digits.' : 'Use a password of at least 8 characters.')
    if (next !== confirm) return setError('The two entries do not match.')

    setBusy(true)
    try {
      if (isStudent && student) {
        if (!(await verifySecret(current.trim(), student.pinSalt, student.pinHash))) {
          throw new Error('Your current PIN is incorrect.')
        }
        const verifier = await createSecret(next.trim())
        update((d) => {
          const target = d.students.find((s) => s.id === student.id)
          if (!target) return
          target.pinHash = verifier.hash
          target.pinSalt = verifier.salt
          target.pinSet = true
          const account = d.users.find((u) => u.id === target.userId)
          if (account) {
            account.passwordHash = verifier.hash
            account.passwordSalt = verifier.salt
          }
          d.audit.unshift({
            id: uid('aud'),
            actorId: session.userId,
            actorRole: 'student',
            actorName: session.displayName,
            action: 'student.pin_change',
            entity: 'student',
            entityId: student.id,
            detail: 'Student changed their own PIN',
            createdAt: new Date().toISOString(),
          })
        })
        toast.success('PIN updated', 'Use your new PIN the next time you sign in.')
      } else {
        if (!user || !(await verifySecret(current, user.passwordSalt, user.passwordHash))) {
          throw new Error('Your current password is incorrect.')
        }
        const verifier = await createSecret(next)
        update((d) => {
          const account = d.users.find((u) => u.id === session.userId)
          if (!account) return
          account.passwordHash = verifier.hash
          account.passwordSalt = verifier.salt
          d.audit.unshift({
            id: uid('aud'),
            actorId: session.userId,
            actorRole: session.role,
            actorName: session.displayName,
            action: 'account.password_change',
            entity: 'user',
            entityId: account.id,
            detail: 'Credential changed by the account holder',
            createdAt: new Date().toISOString(),
          })
        })
        toast.success('Password updated', 'Use your new password the next time you sign in.')
      }

      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your credential.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Identity */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          <Card>
            <CardBody className="flex flex-col items-center text-center">
              <Avatar name={session?.displayName ?? '?'} className="size-16 text-lg" />
              <h2 className="mt-4 font-display text-lg font-extrabold text-ink">
                {session?.displayName}
              </h2>
              <p className="mt-0.5 text-sm text-muted">{session?.email}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Badge tone="brand">{roleLabel[session?.role ?? 'student']}</Badge>
                {user?.status && <StatusBadge status={user.status} />}
              </div>

              <dl className="mt-5 w-full space-y-2.5 border-t border-line pt-4 text-left text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Student ID</dt>
                  <dd className="font-semibold tabular text-ink">{student?.universityId ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Staff ID</dt>
                  <dd className="font-semibold tabular text-ink">{lecturer?.staffId ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Programme</dt>
                  <dd className="text-right font-semibold text-ink">{student?.programme ?? lecturer?.department ?? '—'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Member since</dt>
                  <dd className="font-semibold text-ink">
                    {new Date(user?.createdAt ?? Date.now()).toLocaleDateString('en-GB')}
                  </dd>
                </div>
              </dl>
            </CardBody>
          </Card>
        </motion.div>

        {/* Credential change */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-2"
        >
          <Card>
            <CardHeader
              title={isStudent ? 'Change your PIN' : 'Change your password'}
              description={
                isStudent
                  ? 'Your PIN protects your account and attendance history — never share it.'
                  : 'Use a password you do not use anywhere else. It is stored as a salted hash.'
              }
              actions={<ShieldCheck className="size-5 text-success" aria-hidden="true" />}
            />
            <CardBody>
              <form onSubmit={changeCredential} className="max-w-lg space-y-4" noValidate>
                <FormError message={error} />

                <Field label={isStudent ? 'Current PIN' : 'Current password'} htmlFor="cur" required>
                  <Input
                    id="cur"
                    type={show ? 'text' : 'password'}
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                    autoComplete="current-password"
                    required
                    className="pr-11"
                  />
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={isStudent ? 'New PIN' : 'New password'} htmlFor="new" required hint={isStudent ? '4 digits or more' : 'At least 8 characters'}>
                    <Input
                      id="new"
                      type={show ? 'text' : 'password'}
                      value={next}
                      onChange={(e) => setNext(e.target.value)}
                      autoComplete="new-password"
                      required
                    />
                  </Field>
                  <Field label="Confirm" htmlFor="new2" required>
                    <Input
                      id="new2"
                      type={show ? 'text' : 'password'}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      autoComplete="new-password"
                      required
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" loading={busy} icon={<KeyRound className="size-4" />}>
                    Update {isStudent ? 'PIN' : 'password'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition-colors hover:text-ink"
                  >
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    {show ? 'Hide' : 'Show'} entries
                  </button>
                </div>

                <p className="rounded-lg bg-cream px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                  Your PIN is stored as a PBKDF2-SHA256 verifier with a salt unique to your
                  account — never in clear text. The Express API will switch this to argon2id
                  with a server-side pepper — see the backend deferral notes.
                </p>
              </form>
            </CardBody>
          </Card>
        </motion.div>
      </div>

      {/* Facial identity — students only */}
      {isStudent && student && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
        >
          <Card>
            <CardHeader
              title="Facial identity"
              description={
                isFaceScanAvailable()
                  ? 'The registered face that verifies you when you mark attendance.'
                  : 'Face verification is paused until the classroom ESP32 device is connected.'
              }
              actions={
                enrolled ? (
                  <Badge tone="success" icon={<span aria-hidden="true">●</span>}>
                    Registered
                  </Badge>
                ) : (
                  <Badge tone="neutral" icon={<span aria-hidden="true">○</span>}>
                    Not registered
                  </Badge>
                )
              }
            />
            <CardBody>
              <div className="flex flex-wrap items-start gap-3">
                <span className="rounded-xl bg-brand-soft p-2.5 text-brand">
                  <ScanFace className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-relaxed text-muted">
                    {enrolled
                      ? `Registered on ${faceEnrolment?.enrolledAt ? new Date(faceEnrolment.enrolledAt).toLocaleDateString('en-GB') : 'an earlier date'} under consent v${faceEnrolment?.consent.version ?? '—'}. Your template is encrypted, never shown to staff, and you can delete it at any time.`
                      : !isFaceScanAvailable()
                        ? 'Facial scanning is switched off until the classroom ESP32 device is connected, so no face is captured or stored right now. Attendance uses the QR code, PIN and classroom beacon checks.'
                        : db.settings.biometric.enabled
                          ? 'You have not registered a face yet. Registration is a one-time consented step — without it, attendance asks your lecturer for an assisted identity check.'
                          : 'Facial verification is switched off by your institution, so no facial data is collected.'}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      to="/student/face"
                      variant={enrolled ? 'outline' : 'primary'}
                      size="sm"
                      icon={<ScanFace className="size-4" />}
                    >
                      {enrolled ? 'Manage my face' : 'View facial identity'}
                    </Button>
                    {enrolled && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (
                            !window.confirm(
                              'Delete your facial template? You will need to register again to use face verification.',
                            )
                          )
                            return
                          try {
                            update((d) =>
                              deleteFaceTemplate(
                                d,
                                { studentId: student.id },
                                {
                                  id: session?.userId ?? student.id,
                                  role: 'student',
                                  name: session?.displayName ?? student.fullName,
                                },
                              ),
                            )
                            toast.success('Template deleted', 'Your facial data was removed.')
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : 'Could not delete your template.',
                            )
                          }
                        }}
                        icon={<Trash2 className="size-4" />}
                      >
                        Delete template
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        </motion.div>
      )}

      {/* Institution & data */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Institution" description="Used on reports and exported documents" />
          <CardBody className="flex items-start gap-3">
            <span className="rounded-xl bg-brand-soft p-2.5 text-brand">
              <Building2 className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-sm font-bold text-ink">{institution}</p>
              <p className="mt-1 text-sm text-muted">
                {db.settings.institutionTagline || 'No tagline recorded.'}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Your data" description="Notifications and the data held on this device" />
          <CardBody className="space-y-3">
            <div className="flex items-start gap-3 text-sm text-muted">
              <Mail className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
              <p>
                Notifications are delivered in-app. Email and WhatsApp actions open your own
                mail or messaging app — nothing is sent automatically.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!window.confirm('Reset all data to the original dataset? This cannot be undone.')) return
                  resetData()
                  toast.info('Data reset')
                }}
                icon={<RefreshCw className="size-4" />}
              >
                Reset data
              </Button>
              <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted">
                <UserIcon className="size-3.5" aria-hidden="true" />
                Stored on this device
              </span>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
