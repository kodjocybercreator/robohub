import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ApiError, getJson, postJson } from '@/lib/api'
import { can as canDo, type Permission } from './permissions'
import { useStore } from './StoreProvider'
import type { Lecturer, Role, Student, User } from './types'

/**
 * The signed-in identity, decided by the server.
 *
 * Sign-in posts to `/api/auth/*`, which verifies the verifier in PostgreSQL and
 * sets an `HttpOnly` session cookie. This module never sees a credential: no
 * password, no PIN, and no hash ever reaches the browser. The cookie is invisible
 * to JavaScript, so the identity is re-read from `GET /api/auth/me` on every page
 * load instead of being cached in `sessionStorage`.
 */
export interface AuthSession {
  userId: string
  role: Role
  displayName: string
  email: string
  lecturerId?: string
  studentId?: string
}

interface AuthValue {
  session: AuthSession | null
  /** Resolves to the new session, so a caller can route by role without the store. */
  signInStaff: (email: string, password: string) => Promise<AuthSession | null>
  signInStudent: (universityId: string, pin: string) => Promise<AuthSession | null>
  activateStudent: (
    universityId: string,
    fullName: string,
    pin: string,
  ) => Promise<AuthSession | null>
  /** Verify the old credential and replace it — on the server, never here. */
  changeCredential: (current: string, next: string) => Promise<void>
  signOut: () => void
  can: (permission: Permission) => boolean
}

const AuthContext = createContext<AuthValue | null>(null)

export class AuthError extends Error {}

/** Re-word any failure into the copy a sign-in form shows. */
function authError(error: unknown, fallback: string): AuthError {
  if (error instanceof ApiError || error instanceof Error) return new AuthError(error.message)
  return new AuthError(fallback)
}

async function currentSession(): Promise<AuthSession | null> {
  try {
    const data = await getJson<{ session: AuthSession }>('/api/auth/me')
    return data.session
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [ready, setReady] = useState(false)
  // The signed-out pages read the public state; a session swaps in the full one.
  const { refresh } = useStore()

  /*
   * The cookie outlives the tab (12 h, renewed on use), so the session is
   * resolved once per page load. Nothing is rendered until it is known — a
   * protected route must not flash "signed out" while the request is in flight.
   */
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const next = await currentSession()
        if (!cancelled) setSession(next)
      } catch {
        if (!cancelled) setSession(null)
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /** Load the full state now that a session exists. Never fails the sign-in. */
  const adopt = useCallback(
    async (next: AuthSession | null) => {
      setSession(next)
      if (next) await refresh().catch(() => undefined)
    },
    [refresh],
  )

  const signInStaff = useCallback(
    async (email: string, password: string) => {
      try {
        await postJson('/api/auth/login', { email, password })
        const next = await currentSession()
        await adopt(next)
        return next
      } catch (error) {
        throw authError(error, 'Sign in failed.')
      }
    },
    [adopt],
  )

  const signInStudent = useCallback(
    async (universityId: string, pin: string) => {
      try {
        await postJson('/api/auth/student-login', { universityId, pin })
        const next = await currentSession()
        await adopt(next)
        return next
      } catch (error) {
        throw authError(error, 'Sign in failed.')
      }
    },
    [adopt],
  )

  /**
   * First-time activation. The student must already be on the roster and the
   * typed name must match it; the server hashes the PIN and creates the account.
   */
  const activateStudent = useCallback(
    async (universityId: string, fullName: string, pin: string) => {
      try {
        await postJson('/api/auth/activate', { universityId, fullName, pin })
        const next = await currentSession()
        await adopt(next)
        return next
      } catch (error) {
        throw authError(error, 'Activation failed.')
      }
    },
    [adopt],
  )

  const changeCredential = useCallback(async (current: string, next: string) => {
    try {
      await postJson('/api/auth/password', { current, next })
    } catch (error) {
      throw authError(error, 'Could not update your credential.')
    }
  }, [])

  const signOut = useCallback(() => {
    setSession(null)
    // The server call is best-effort: the local session is gone either way, and
    // the row expires on its own if the request never lands. The store drops
    // back to the public state, so no signed-out screen keeps the old data.
    void postJson('/api/auth/logout')
      .catch(() => undefined)
      .then(() => refresh().catch(() => undefined))
  }, [refresh])

  const can = useCallback(
    (permission: Permission) => canDo(session?.role, permission),
    [session?.role],
  )

  const value = useMemo<AuthValue>(
    () => ({ session, signInStaff, signInStudent, activateStudent, changeCredential, signOut, can }),
    [session, signInStaff, signInStudent, activateStudent, changeCredential, signOut, can],
  )

  if (!ready) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cream-light">
        <div className="flex flex-col items-center gap-4">
          <div className="size-10 animate-spin rounded-full border-2 border-line border-t-brand" />
          <p className="text-sm text-muted">Checking your session…</p>
        </div>
      </main>
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Convenience lookups for the signed-in identity. */
export function useCurrentUser(): {
  user: User | null
  student: Student | null
  lecturer: Lecturer | null
} {
  const { session } = useAuth()
  const { db } = useStore()

  return useMemo(() => {
    if (!session) return { user: null, student: null, lecturer: null }
    return {
      user: db.users.find((u) => u.id === session.userId) ?? null,
      student: session.studentId
        ? (db.students.find((s) => s.id === session.studentId) ?? null)
        : null,
      lecturer: session.lecturerId
        ? (db.lecturers.find((l) => l.id === session.lecturerId) ?? null)
        : null,
    }
  }, [session, db])
}
