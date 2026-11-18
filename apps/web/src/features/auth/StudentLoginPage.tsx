import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Fingerprint, KeyRound } from 'lucide-react'
import { AuthShell } from './AuthShell'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input } from '@/components/ui/Form'
import { useAuth } from '@/store/AuthProvider'
import { useToast } from '@/components/ui/Toast'
import { CLASS_ROSTER } from '@/data/roster'

export default function StudentLoginPage() {
  const { session, signInStudent } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const [universityId, setUniversityId] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to="/student" replace />

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signInStudent(universityId, pin)
      toast.success('Welcome back', 'Signed in to the student portal.')
      navigate('/student', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Student portal"
      subtitle="Sign in to view your classes, attendance history and pending enrolment requests."
      footer={
        <>
          First time here?{' '}
          <Link to="/activate" className="font-semibold text-brand hover:text-brand-deep">
            Activate your account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormError message={error} />

        <Field
          label="Index number"
          htmlFor="sid"
          required
          hint="Example: FCM.41.031.023.25 (dots optional)"
        >
          <Input
            id="sid"
            value={universityId}
            onChange={(e) => setUniversityId(e.target.value)}
            placeholder="FCM.41.031.023.25"
            autoComplete="username"
            required
            className="uppercase"
          />
        </Field>

        <Field label="PIN" htmlFor="spin" required>
          <div className="relative">
            <Input
              id="spin"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              autoComplete="current-password"
              required
              className="pl-10 tracking-[0.3em]"
            />
            <KeyRound
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
          </div>
        </Field>

        <Button
          type="submit"
          loading={busy}
          block
          size="lg"
          icon={<Fingerprint className="size-4" />}
        >
          Sign in
        </Button>
      </form>

      <section
        aria-labelledby="class-roster-heading"
        className="mt-6 rounded-xl border border-line bg-cream p-4"
      >
        <h2
          id="class-roster-heading"
          className="font-display text-sm font-extrabold uppercase tracking-wide text-ink"
        >
          Class list — sign-in details
        </h2>
        <ul className="mt-3 space-y-2">
          {CLASS_ROSTER.map((member) => (
            <li
              key={member.indexNumber}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs"
            >
              <span className="font-semibold text-ink">{member.fullName}</span>
              <span className="font-mono text-muted">{member.indexNumber}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-muted">
          Use your index number as shown above. The class PIN is{' '}
          <span className="font-mono font-semibold text-ink">4821</span> — you can change it
          from your profile after signing in.
        </p>
      </section>

    </AuthShell>
  )
}
