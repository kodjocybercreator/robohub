/**
 * Vercel entry point: everything under /api/* lands here, the SPA rewrite
 * handles every other path.
 *
 * This file is deliberately the ONLY module in `api/` — Vercel turns every
 * file in the `api` directory into its own serverless function, and the Hobby
 * plan caps a deployment at 12. The Express app itself is bundled by
 * `scripts/bundle-api.mjs` into `../server-dist/app.js` (Vercel only
 * transpiles files inside `api/`, and Node's ESM loader will not resolve an
 * extensionless relative import), hence the explicit `.js` specifier.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from '../server-dist/app.js'

/** Express consumes plain Node request/response objects. */
type NodeListener = (req: IncomingMessage, res: ServerResponse) => void

const app = createApp()
const listener = app as unknown as NodeListener

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  listener(req, res)
}
