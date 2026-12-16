/**
 * Local API server for development.
 *
 *   npm run api:dev            http://127.0.0.1:8787/api/health
 *
 * Vercel runs `api/index.ts`; this script does the same job on one machine so
 * the backend can be exercised without a deployment. It reads `DATABASE_URL`
 * from the environment or the gitignored `.env.local` (same loader as
 * `seed-db.ts`), and it listens on the loopback address only — the API is not
 * meant to be reachable from the network while it is being developed.
 *
 * Port: `PORT` or 8787 (the SPA dev server owns 5173).
 * Host: `HOST` or 127.0.0.1 — the Docker image sets `HOST=0.0.0.0` so the
 * published port can reach it; the host mapping still exposes only loopback.
 */
import { readFileSync } from 'node:fs'
import { createApp } from '../server/app'

function loadDatabaseUrl(): void {
  if (process.env.DATABASE_URL) return
  try {
    const raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    for (const entry of raw.split(/\r?\n/)) {
      if (!entry.startsWith('DATABASE_URL=')) continue
      process.env.DATABASE_URL = entry.slice('DATABASE_URL='.length).trim()
      return
    }
  } catch {
    /* no local environment file — reported below */
  }
}

loadDatabaseUrl()

if (!process.env.DATABASE_URL) {
  console.error('[api] DATABASE_URL is not set and apps/web/.env.local has no DATABASE_URL line.')
  process.exit(1)
}

// An empty or non-numeric `PORT` falls back to 8787 (port 0 would ask the OS
// for any free port, which makes the URL unpredictable).
const configured = Number(process.env.PORT)
const port = Number.isInteger(configured) && configured > 0 ? configured : 8787
const host = process.env.HOST || '127.0.0.1'

createApp().listen(port, host, () => {
  console.log(`[api] listening on http://${host}:${port}/api/health`)
})
