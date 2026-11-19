/**
 * Environment contract for the API bundle.
 *
 * Secrets come from Vercel environment variables (and `.env.local` for local
 * work — gitignored). Nothing under api/ reads a file or hard-codes a value.
 */

/** Read a required environment variable, failing loudly when it is absent. */
export function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`[api] missing required environment variable: ${name}`)
  return value
}

/** True only on Vercel production deployments (used for cookie hardening). */
export const isProduction = process.env.VERCEL_ENV === 'production'
