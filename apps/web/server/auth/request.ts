/**
 * Request facts the auth layer needs: who is calling, from where, with what.
 *
 * Kept in one place so the rate limiter and the session store agree on the
 * client address — two different answers to "which IP is this?" would let an
 * attacker buy a second budget just by hitting a different endpoint.
 */
import type { Request } from 'express'

/**
 * The caller's IP, used only as a rate-limit bucket key.
 *
 * `X-Forwarded-For` is client-controlled unless a trusted proxy overwrote it,
 * so it is read ONLY when the function is actually running on Vercel (whose
 * edge sets it and strips inbound copies). Everywhere else — tests, a local
 * Node server — the socket address is the honest answer. We do not enable
 * `trust proxy`, because Express would then trust the header unconditionally.
 */
export function clientIp(req: Request): string {
  if (process.env.VERCEL) {
    const header = req.headers['x-forwarded-for']
    const first = (Array.isArray(header) ? header[0] : header)?.split(',')[0]?.trim()
    if (first) return first
  }
  return req.socket.remoteAddress ?? 'unknown'
}

/** The `User-Agent` header, trimmed to something a `text` column should hold. */
export function userAgent(req: Request): string | null {
  const header = req.headers['user-agent']
  if (!header) return null
  return header.slice(0, 512)
}
