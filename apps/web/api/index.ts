/**
 * Vercel entry point — the ONE function behind `/api/*`.
 *
 * Two platform constraints shape this file:
 *
 * 1. Vercel turns every file in `api/` into its own serverless function and
 *    the Hobby plan caps a deployment at 12, so this is the only module here.
 *    The Express app is bundled by `scripts/bundle-api.mjs` into
 *    `../server-dist/app.js`: Vercel only transpiles files inside `api/`, and
 *    Node's ESM loader refuses an extensionless relative TypeScript import.
 * 2. The route Vercel derives from `api/index.ts` is `/api` alone, so
 *    `vercel.json` rewrites every `/api/<path…>` to `/api?original=<path…>`
 *    (the documented "one function, rewrites send related paths to it"
 *    pattern). `restoreOriginalPath` puts the real path back before Express
 *    routes it; requests that arrive unrewritten carry no `original` and are
 *    left untouched.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from '../server-dist/app.js'

/** Express consumes plain Node request/response objects. */
type NodeListener = (req: IncomingMessage, res: ServerResponse) => void

const app = createApp()
const listener = app as unknown as NodeListener

/**
 * Undo the `/api/*` → `/api?original=*` rewrite.
 *
 * Without this, Express would only ever see `/api` and every real route
 * (`/api/auth/login`, `/api/rpc/:method`, …) would fall through to its 404.
 */
function restoreOriginalPath(req: IncomingMessage): void {
  const incoming = req.url ?? '/'
  const split = incoming.indexOf('?')
  const path = split === -1 ? incoming : incoming.slice(0, split)
  // Only the rewritten destination (`/api`) carries a synthetic `original`;
  // a client that sends its own `?original=` to a real route is left alone.
  if (path !== '/api' && path !== '/api/') return

  const params = new URLSearchParams(split === -1 ? '' : incoming.slice(split + 1))
  const original = params.get('original')
  if (original === null) return

  params.delete('original')
  const query = params.toString()
  req.url = `/api/${original}${query ? `?${query}` : ''}`
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  restoreOriginalPath(req)
  listener(req, res)
}
