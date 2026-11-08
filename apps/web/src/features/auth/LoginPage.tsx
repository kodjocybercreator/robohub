import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, LogIn } from 'lucide-react'
import { AuthShell } from './AuthShell'
import { Button } from '@/components/ui/Button'
import { Field, FormError, Input } from '@/components/ui/Form'
import { useAuth } from '@/store/AuthProvider'
import { useToast } from '@/components/ui/Toast'
import { useStore } from '@/store/StoreProvider'
import { DemoCredentials } from './DemoCredentials'

export default function LoginPage() {
  const { session, signInStaff, can } = useAuth()
  const { db } = useStore()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Already signed in — go where this role belongs.
  if (session) {
    if (session.role === 'student') return <Navigate to="/student" replace />
    if (can('admin.dashboard') && session.role !== 'lecturer') return <Navigate to="/admin" replace />
    return <Navigate to="/lecturer" replace />
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signInStaff(email, password)
      const target = (location.state as { from?: string } | null)?.from
      const role = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())?.role
      toast.success('Welcome back', 'You are signed in.')
      navigate(target ?? (role === 'admin' || role === 'super_admin' ? '/admin' : '/lecturer'), {
        replace: true,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Lecturer & administrator sign in"
      subtitle="Use your institutional account to manage classes, sessions and attendance records."
      footer={
        <>
          Are you a student?{' '}
          <Link to="/student/login" className="font-semibold text-brand hover:text-brand-deep">
            Open the student portal
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormError message={error} />

        <Field label="Email address" htmlFor="email" required>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="lecturer@robohub.edu.gh"
          />
        </Field>

        <Field label="Password" htmlFor="password" required>
          <div className="relative">
            <Input
              id="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted transition-colors hover:text-ink"
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>

        <Button type="submit" loading={busy} block size="lg" icon={<LogIn className="size-4" />}>
          Sign in
        </Button>
      </form>

      <DemoCredentials />
    </AuthShell>
  )
}
