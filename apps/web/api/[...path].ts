/**
 * Vercel entry point: everything under /api/* lands here, the SPA rewrite
 * handles every other path.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from './app'

/** Express consumes plain Node request/response objects. */
type NodeListener = (req: IncomingMessage, res: ServerResponse) => void

const app = createApp()
const listener = app as unknown as NodeListener

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  listener(req, res)
}
