import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { UserPlus, ShieldCheck } from 'lucide-react'
import { AuthShell } from './AuthShell'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input } from '@/components/ui/Form'
import { useAuth } from '@/store/AuthProvider'
import { useToast } from '@/components/ui/Toast'

/**
 * First-time student activation.
 *
 * The student must already exist in the university record — typing an
 * arbitrary ID never creates an identity. The full name must match the
 * record on file before a PIN can be set.
 */
export default function ActivatePage() {
  const { session, activateStudent } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const [universityId, setUniversityId] = useState('')
  const [fullName, setFullName] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to="/student" replace />

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (pin.length < 4) {
      setError('Choose a PIN of at least 4 digits.')
      return
    }
    if (pin !== confirm) {
      setError('The two PINs do not match.')
      return
    }

    setBusy(true)
    try {
      await activateStudent(universityId, fullName, pin)
      toast.success('Account activated', 'Welcome to the ROBOHUB student portal.')
      navigate('/student', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Activate your account"
      subtitle="Confirm your university identity once, then you can sign in with your University ID and PIN."
      footer={
        <>
          Already activated?{' '}
          <Link to="/student/login" className="font-semibold text-brand hover:text-brand-deep">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormError message={error} />

        <div className="rounded-xl border border-line bg-cream p-3.5">
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            Your details must match the university record exactly. If activation fails,
            contact your lecturer — they can verify you in person.
          </p>
        </div>

        <Field label="Index number" htmlFor="aid" required hint="Example: FCM.41.031.023.25">
          <Input
            id="aid"
            value={universityId}
            onChange={(e) => setUniversityId(e.target.value)}
            placeholder="FCM.41.031.023.25"
            autoComplete="username"
            required
            className="uppercase"
          />
        </Field>

        <Field
          label="Full name"
          htmlFor="aname"
          required
          hint="Exactly as it appears on your university record"
        >
          <Input
            id="aname"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Floyd Aggyei"
            autoComplete="name"
            required
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Create PIN" htmlFor="apin" required hint="4 digits or more">
            <Input
              id="apin"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              autoComplete="new-password"
              required
              className="tracking-[0.3em]"
            />
          </Field>
          <Field label="Confirm PIN" htmlFor="apin2" required>
            <Input
              id="apin2"
              type="password"
              inputMode="numeric"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••"
              autoComplete="new-password"
              required
              className="tracking-[0.3em]"
            />
          </Field>
        </div>

        <Button type="submit" loading={busy} block size="lg" icon={<UserPlus className="size-4" />}>
          Activate account
        </Button>
      </form>
    </AuthShell>
  )
}
