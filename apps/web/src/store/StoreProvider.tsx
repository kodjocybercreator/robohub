import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Database } from './db'
import { ApiError, commitChanges, diffState, fetchState, fetchPublicState } from '@/lib/api'

/**
 * The application state, now held by the API.
 *
 * The provider reads the whole state once from `GET /api/state`, hands it to the
 * screens, and after each edit sends only the rows that changed to
 * `POST /api/state/commit`. Screens keep the same synchronous `update(recipe)`
 * contract they had against `localStorage` — the recipe runs on a clone, the
 * result is applied immediately, and the write is queued behind the previous one
 * so two quick edits cannot overtake each other.
 *
 * Honest status: the view is optimistic. A commit the server refuses leaves the
 * screen ahead of the database until the reload below corrects it, and the
 * refusal is logged rather than shown. The business rules for an edit still run
 * in this browser; the server decides who may write which table
 * (`server/store/commit.ts`) and owns every credential.
 */
interface StoreValue {
  db: Database
  ready: boolean
  /**
   * Apply a change to a cloned draft, persist it and return whatever the
   * recipe returns — so callers can report generated IDs, tokens, errors.
   *
   * Recipes may be async (they read templates or hash nothing themselves);
   * `await update(...)` then persists once the recipe has settled.
   */
  update: <T>(recipe: (draft: Database) => T) => T
  /**
   * Re-read the server's state.
   *
   * Needed after a call that ran on the server (`POST /api/rpc/:method`): the
   * server wrote rows this browser never saw, so the view is refreshed from it.
   */
  refresh: () => Promise<void>
  /** Same reload, for the buttons that used to restore the demo dataset. */
  resetData: () => void
}

const StoreContext = createContext<StoreValue | null>(null)

function BootScreen({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream-light px-6">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        {onRetry ? (
          <>
            <p className="text-sm text-muted">{message}</p>
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-deep"
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <div className="size-10 animate-spin rounded-full border-2 border-line border-t-brand" />
            <p className="text-sm text-muted">{message}</p>
          </>
        )}
      </div>
    </main>
  )
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Database | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const dbRef = useRef<Database | null>(null)
  /** Writes queue here: one commit is in flight at a time, in call order. */
  const queue = useRef<Promise<void>>(Promise.resolve())

  /**
   * Read the state this page is allowed to have.
   *
   * A session gets the whole application; a signed-out visitor gets the public
   * part (classes, settings, live invitation links — no people, no history).
   * The session can change under us (sign-in, sign-out), which is why this is
   * callable at any time as `refresh()`.
   */
  const load = useCallback(async () => {
    let next: Database
    try {
      next = await fetchState()
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error
      next = await fetchPublicState()
    }
    dbRef.current = next
    setDb(next)
    setError('')
  }, [])

  useEffect(() => {
    let cancelled = false
    void load().catch((err: unknown) => {
      if (cancelled) return
      setError(err instanceof Error ? err.message : 'Could not load the ROBOHUB data.')
    })
    return () => {
      cancelled = true
    }
  }, [attempt, load])

  const update = useCallback(
    <T,>(recipe: (draft: Database) => T): T => {
      const current = dbRef.current
      if (!current) throw new Error('Store is not ready yet')

      const draft = structuredClone(current)
      const result = recipe(draft)

      const commit = (): void => {
        // Show the change now; the server is told right after, in order.
        dbRef.current = draft
        setDb(draft)

        const changes = diffState(current, draft)
        if (Object.keys(changes).length === 0) return

        queue.current = queue.current
          .then(() => commitChanges(changes))
          .then(() => undefined)
          .catch((err: unknown) => {
            console.error('[robohub] the server refused this change', err)
            // The screen is ahead of the database — read the truth back.
            return load().catch(() => undefined)
          })
      }

      /*
       * Some services return a promise (they read a stored template). The draft
       * is only sent once that work settles, so a rejected action never writes a
       * half-finished change. Callers `await update(...)`.
       */
      if (result instanceof Promise) {
        return result.then((value) => {
          commit()
          return value
        }) as T
      }

      commit()
      return result
    },
    [load],
  )

  const resetData = useCallback(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not reload the ROBOHUB data.')
    })
  }, [load])

  const value = useMemo<StoreValue | null>(
    () => (db ? { db, ready: true, update, refresh: load, resetData } : null),
    [db, update, load, resetData],
  )

  if (!value) {
    // Boot screens are the whole document, so they are <main> landmarks —
    // otherwise automated audits (and screen readers) see no main landmark.
    return error ? (
      <BootScreen message={error} onRetry={() => setAttempt((n) => n + 1)} />
    ) : (
      <BootScreen message="Preparing ROBOHUB Attendance…" />
    )
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}
