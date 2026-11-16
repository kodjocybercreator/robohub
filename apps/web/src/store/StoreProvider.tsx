import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { buildSeed } from './seed'
import { STORAGE_KEY, clearDatabase, loadDatabase, saveDatabase, type Database } from './db'
import { purgeExpiredAttempts } from '@/services/biometrics'

interface StoreValue {
  db: Database
  ready: boolean
  /**
   * Apply a change to a cloned draft, persist it and return whatever the
   * recipe returns — so callers can report generated IDs, tokens, errors.
   *
   * Recipes may be async (they hash passwords); `await update(...)` then
   * persists only once the recipe has settled.
   */
  update: <T>(recipe: (draft: Database) => T) => T
  /** Restore the installation's original dataset. */
  resetData: () => void
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Database | null>(null)
  const dbRef = useRef<Database | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const existing = await loadDatabase()
      let next = existing ?? (await buildSeed())
      /*
       * Biometric retention is a policy, not a button. The administrator's
       * "Run retention purge" action stays available, but the schedule is
       * enforced here on every hydrate so expired attempt-audit rows cannot
       * simply accumulate because nobody pressed it.
       *
       * docs/BIOMETRICS.md §5 — retention must run server-side too.
       */
      const removed = purgeExpiredAttempts(next, {
        id: 'system',
        role: 'super_admin',
        name: 'Retention policy',
      })
      if (removed > 0) saveDatabase(next)

      if (!cancelled) {
        if (!existing) saveDatabase(next)
        dbRef.current = next
        setDb(next)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /*
   * Cross-tab synchronisation.
   *
   * Two tabs on this origin (a lecturer approving an assisted check, the
   * student waiting on it) each keep their own in-memory copy of the store.
   * When another tab persists a change the browser fires a `storage` event
   * here — and never in the tab that wrote — so reloading from storage can
   * never loop back on itself. Re-reading re-renders every subscriber: the
   * student's "Waiting for your lecturer" screen advances the moment the
   * lecturer approves, and the live table picks up new check-ins without a
   * manual reload.
   *
   * Known limit of this front-end-only build: writes that are in flight
   * while an event lands can briefly race. A real backend replaces this with
   * server push (see docs/BACKEND-DEFERRAL.md).
   */
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea && event.storageArea !== window.localStorage) return
      // `key === null` means storage.clear(); treat both as "store changed".
      if (event.key !== null && event.key !== STORAGE_KEY) return
      void loadDatabase().then((next) => {
        // Cleared by a write still in flight — keep the current view.
        if (!next) return
        dbRef.current = next
        setDb(next)
      })
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const update = useCallback(<T,>(recipe: (draft: Database) => T): T => {
    const current = dbRef.current
    if (!current) throw new Error('Store is not ready yet')

    const draft = structuredClone(current)
    const result = recipe(draft)

    const commit = () => {
      dbRef.current = draft
      saveDatabase(draft)
      setDb(draft)
    }

    /*
     * Some services are async — password hashing happens inside them. The
     * draft is only persisted once that work settles, so a rejected action
     * never writes a half-finished change. Callers `await update(...)`.
     */
    if (result instanceof Promise) {
      return result.then((value) => {
        commit()
        return value
      }) as T
    }

    commit()
    return result
  }, [])

  const resetData = useCallback(() => {
    void (async () => {
      clearDatabase()
      const fresh = await buildSeed()
      saveDatabase(fresh)
      dbRef.current = fresh
      setDb(fresh)
    })()
  }, [])

  const value = useMemo<StoreValue | null>(
    () => (db ? { db, ready: true, update, resetData } : null),
    [db, update, resetData],
  )

  if (!value) {
    // Boot screen is the whole document until the store hydrates, so it is a
    // <main> landmark — otherwise automated audits (and screen readers) see a
    // page with no main while this is on screen.
    return (
      <main className="flex min-h-screen items-center justify-center bg-cream-light">
        <div className="flex flex-col items-center gap-4">
          <div className="size-10 animate-spin rounded-full border-2 border-line border-t-brand" />
          <p className="text-sm text-muted">Preparing ROBOHUB Attendance…</p>
        </div>
      </main>
    )
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}
