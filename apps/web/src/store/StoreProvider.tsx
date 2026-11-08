import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { buildSeed } from './seed'
import { clearDatabase, loadDatabase, saveDatabase, type Database } from './db'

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
  /** Restore the sample dataset. */
  resetDemoData: () => void
  /** True while this build has no backend connected. */
  demoMode: boolean
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Database | null>(null)
  const dbRef = useRef<Database | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const existing = loadDatabase()
      const next = existing ?? (await buildSeed())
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

  const resetDemoData = useCallback(() => {
    void (async () => {
      clearDatabase()
      const fresh = await buildSeed()
      saveDatabase(fresh)
      dbRef.current = fresh
      setDb(fresh)
    })()
  }, [])

  const value = useMemo<StoreValue | null>(
    () => (db ? { db, ready: true, update, resetDemoData, demoMode: true } : null),
    [db, update, resetDemoData],
  )

  if (!value) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream-light">
        <div className="flex flex-col items-center gap-4">
          <div className="size-10 animate-spin rounded-full border-2 border-line border-t-brand" />
          <p className="text-sm text-muted">Preparing ROBOHUB Attendance…</p>
        </div>
      </div>
    )
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}
