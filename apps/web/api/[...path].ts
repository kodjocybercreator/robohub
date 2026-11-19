/**
 * Vercel entry point: everything under /api/* lands here, the SPA rewrite
 * handles every other path.
 *
 * This file is deliberately the ONLY module in `api/` — Vercel turns every
 * file in the `api` directory into its own serverless function, and the Hobby
 * plan caps a deployment at 12. The Express app itself lives in `../server`
 * (`app.ts`, `auth/`, `rpc/`, `store/`) and is bundled into this one function.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from '../server/app'

/** Express consumes plain Node request/response objects. */
type NodeListener = (req: IncomingMessage, res: ServerResponse) => void

const app = createApp()
const listener = app as unknown as NodeListener

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  listener(req, res)
}
