/**
 * In-memory sliding-window rate limiting for sign-in.
 *
 * SCOPE, HONESTLY STATED: this limits **one process only**. On Vercel every
 * warm function instance keeps its own Map, and a cold start resets it, so the
 * real ceiling is (instances × 10) per 5 minutes rather than a hard global 10.
 * That is still the useful property — a single attacking client cannot stream
 * thousands of password guesses through one instance — but it is NOT a
 * substitute for a shared counter. When the API gets a durable store, swap this
 * module's implementation for Redis/Upstash (or a `auth_attempts` table) and
 * keep the same `check` / `record` / `reset` surface so routes do not change.
 *
 * Why only failures consume budget: ten genuine sign-ins from one campus NAT in
 * five minutes is normal; ten *failed* ones is not. A successful sign-in clears
 * the bucket, so a shared address never locks itself out.
 */
import type { Request, Response } from 'express'
import { clientIp } from './request'

export interface RateLimitRule {
  /** Failures allowed inside the window before requests are refused. */
  limit: number
  /** Window length, in milliseconds. */
  windowMs: number
}

export interface RateLimitVerdict {
  allowed: boolean
  /** Failures still available before refusal. */
  remaining: number
  /** Seconds until the oldest failure leaves the window (for `Retry-After`). */
  retryAfterSeconds: number
}

export interface SlidingWindowLimiter {
  /** Inspect the bucket without recording anything. */
  check(key: string): RateLimitVerdict
  /** Record a failure. */
  record(key: string): void
  /** Forget a key (successful sign-in, tests). Omit the key to clear everything. */
  reset(key?: string): void
  /** Number of tracked keys — diagnostics only. */
  size(): number
}

/** Above this, idle buckets are evicted so a scan cannot grow the map forever. */
const MAX_KEYS = 10_000

export function createSlidingWindowLimiter(rule: RateLimitRule): SlidingWindowLimiter {
  /** key → timestamps of failures, ascending. */
  const buckets = new Map<string, number[]>()

  const prune = (key: string, now: number): number[] => {
    const stamps = buckets.get(key)
    if (!stamps) return []
    const cutoff = now - rule.windowMs
    let keepFrom = 0
    while (keepFrom < stamps.length && stamps[keepFrom] <= cutoff) keepFrom++
    const live = keepFrom === 0 ? stamps : stamps.slice(keepFrom)
    if (live.length === 0) buckets.delete(key)
    else buckets.set(key, live)
    return live
  }

  const evictIdle = (now: number): void => {
    if (buckets.size <= MAX_KEYS) return
    for (const key of [...buckets.keys()]) {
      if (buckets.size <= MAX_KEYS) return
      prune(key, now)
    }
    // Still oversized (a genuine flood): drop the oldest insertions. Map keeps
    // insertion order, so this is the closest thing to an LRU without a clock.
    for (const key of [...buckets.keys()]) {
      if (buckets.size <= MAX_KEYS) return
      buckets.delete(key)
    }
  }

  return {
    check(key: string): RateLimitVerdict {
      const now = Date.now()
      const live = prune(key, now)
      const remaining = Math.max(0, rule.limit - live.length)
      const oldest = live[0]
      const retryAfterSeconds =
        remaining > 0 || oldest === undefined
          ? 0
          : Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000))
      return { allowed: remaining > 0, remaining, retryAfterSeconds }
    },

    record(key: string): void {
      const now = Date.now()
      const live = prune(key, now)
      live.push(now)
      buckets.set(key, live)
      evictIdle(now)
    },

    reset(key?: string): void {
      if (key === undefined) buckets.clear()
      else buckets.delete(key)
    },

    size(): number {
      return buckets.size
    },
  }
}

/**
 * Sign-in budget: 10 failed attempts per IP per 5 minutes, shared by
 * `/login` and `/student-login` (separate buckets would double the attacker's
 * budget for free).
 */
export const SIGN_IN_RULE: RateLimitRule = { limit: 10, windowMs: 5 * 60 * 1000 }

export const signInLimiter = createSlidingWindowLimiter(SIGN_IN_RULE)

/** Test hook: forget every bucket. */
export function resetSignInLimits(): void {
  signInLimiter.reset()
}

/**
 * Refuse the request with 429 when the caller is out of budget.
 *
 * Returns true when the caller may proceed. The response is written here so
 * both sign-in routes cannot drift apart in their refusal copy.
 */
export function rejectIfRateLimited(req: Request, res: Response): boolean {
  const verdict = signInLimiter.check(clientIp(req))
  if (verdict.allowed) return true
  res.setHeader('Retry-After', String(verdict.retryAfterSeconds))
  res.status(429).json({
    error: `Too many sign-in attempts. Try again in ${verdict.retryAfterSeconds} seconds.`,
  })
  return false
}
