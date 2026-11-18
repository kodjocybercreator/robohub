import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { createSecret, isCurrentHash, verifySecret } from './credentials'
import { normaliseIndexNumber } from '@/data/roster'
import { can as canDo, type Permission } from './permissions'
import { useStore } from './StoreProvider'
import type { Lecturer, Role, Student, User } from './types'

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
  signInStaff: (email: string, password: string) => Promise<void>
  signInStudent: (universityId: string, pin: string) => Promise<void>
  activateStudent: (universityId: string, fullName: string, pin: string) => Promise<void>
  signOut: () => void
  can: (permission: Permission) => boolean
}

const AuthContext = createContext<AuthValue | null>(null)
const SESSION_KEY = 'robohub.attendance.session'

export class AuthError extends Error {}

function readStoredSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as AuthSession) : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { db, update } = useStore()
  const [session, setSession] = useState<AuthSession | null>(readStoredSession)

  const persist = useCallback((next: AuthSession | null) => {
    if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else sessionStorage.removeItem(SESSION_KEY)
    setSession(next)
  }, [])

  const signInStaff = useCallback(
    async (email: string, password: string) => {
      const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
      const genericError = new AuthError('Those details do not match an active account.')

      if (!user || user.status !== 'active') throw genericError
      if (!(await verifySecret(password, user.passwordSalt, user.passwordHash))) {
        throw genericError
      }

      /*
       * Credentials created before v3 were digested with one shared salt.
       * A successful sign-in is the only moment the clear text is available,
       * so that is when they are re-hashed with a per-account salt.
       */
      const upgrade = isCurrentHash(user.passwordHash) ? null : await createSecret(password)

      let lecturerId: string | undefined
      if (user.role === 'lecturer' || user.role === 'super_admin' || user.role === 'admin') {
        lecturerId = db.lecturers.find((l) => l.userId === user.id)?.id
      }

      update((draft) => {
        const target = draft.users.find((u) => u.id === user.id)
        if (!target) return
        target.lastLoginAt = new Date().toISOString()
        if (upgrade) {
          target.passwordHash = upgrade.hash
          target.passwordSalt = upgrade.salt
        }
      })

      persist({
        userId: user.id,
        role: user.role,
        displayName: user.displayName,
        email: user.email,
        lecturerId,
      })
    },
    [db, update, persist],
  )

  const signInStudent = useCallback(
    async (universityId: string, pin: string) => {
      const id = normaliseIndexNumber(universityId)
      const student = db.students.find(
        (s) => normaliseIndexNumber(s.universityId) === id,
      )
      const genericError = new AuthError('Index number or PIN is incorrect.')

      if (!student || !student.pinSet || student.status !== 'active') throw genericError
      if (!(await verifySecret(pin.trim(), student.pinSalt, student.pinHash))) {
        throw genericError
      }

      persist({
        userId: student.userId ?? student.id,
        role: 'student',
        displayName: student.fullName,
        email: student.universityEmail,
        studentId: student.id,
      })
    },
    [db, persist],
  )

  /**
   * First-time activation. The student must already exist in the university
   * student record — a typed ID alone never creates an identity here.
   */
  const activateStudent = useCallback(
    async (universityId: string, fullName: string, pin: string) => {
      const id = normaliseIndexNumber(universityId)
      const student = db.students.find(
        (s) => normaliseIndexNumber(s.universityId) === id,
      )

      if (!student) {
        throw new AuthError('We could not find that index number. Contact your lecturer.')
      }
      if (student.pinSet) {
        throw new AuthError('This ID already has an account. Please sign in instead.')
      }
      if (pin.length < 4) throw new AuthError('Choose a PIN of at least 4 digits.')

      const normalisedName = fullName.trim().toLowerCase()
      if (normalisedName !== student.fullName.toLowerCase()) {
        throw new AuthError('The full name does not match the university record.')
      }

      const userId = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
      // One verifier per account, never a shared salt.
      const verifier = await createSecret(pin.trim())

      update((draft) => {
        const target = draft.students.find((s) => s.id === student.id)
        if (!target) return
        target.pinSet = true
        target.pinHash = verifier.hash
        target.pinSalt = verifier.salt
        target.userId = userId
        draft.users.push({
          id: userId,
          email: student.universityEmail,
          passwordHash: verifier.hash,
          passwordSalt: verifier.salt,
          role: 'student' as Role,
          status: 'active',
          displayName: student.fullName,
          createdAt: new Date().toISOString(),
        })
        draft.audit.unshift({
          id: `aud_${crypto.randomUUID().slice(0, 12)}`,
          actorId: userId,
          actorRole: 'student',
          actorName: student.fullName,
          action: 'student.activate',
          entity: 'student',
          entityId: student.id,
          detail: `Activated account for ${student.universityId}`,
          createdAt: new Date().toISOString(),
        })
      })

      persist({
        userId,
        role: 'student',
        displayName: student.fullName,
        email: student.universityEmail,
        studentId: student.id,
      })
    },
    [db, update, persist],
  )

  const signOut = useCallback(() => persist(null), [persist])

  const can = useCallback(
    (permission: Permission) => canDo(session?.role, permission),
    [session?.role],
  )

  const value = useMemo<AuthValue>(
    () => ({ session, signInStaff, signInStudent, activateStudent, signOut, can }),
    [session, signInStaff, signInStudent, activateStudent, signOut, can],
  )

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
