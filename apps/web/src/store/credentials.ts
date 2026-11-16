/**
 * Credential hashing — student PINs and staff passwords.
 *
 * HONEST STATUS: this runs in the browser while the backend is deferred, so
 * the verifier sits in localStorage next to the data it protects. That is
 * acceptable for demonstration and review only. The Express API must move
 * this to argon2id with a server-side pepper (see docs/BACKEND-DEFERRAL.md).
 *
 * What this module does guarantee, in both builds:
 *   - No PIN or password is ever stored in clear text.
 *   - Every credential gets its own random salt (no shared/global salt).
 *   - Comparison is constant-time-ish, so a failed attempt does not leak the
 *     stored digest through string-comparison timing.
 *   - v2 stores (which kept PINs in clear text) are migrated forward: the
 *     clear text is replaced by a fresh PBKDF2 verifier and deleted.
 *
 * Verifier format (self-describing, so old rows stay verifiable):
 *   pbkdf2$<iterations>$<hex digest>   current
 *   <bare hex digest>                  legacy v2 salted SHA-256 (upgraded on
 *                                       the next successful sign-in)
 */

/** How many PBKDF2 rounds new credentials use. */
const PBKDF2_ITERATIONS = 120_000
const PBKDF2_PREFIX = 'pbkdf2'

/**
 * The single salt v2 used for every staff account. It is kept only so those
 * legacy digests can still be verified, and is replaced the next time the
 * account signs in successfully.
 */
export const LEGACY_SALT = 'robohub-demo-salt'

export interface SecretVerifier {
  hash: string
  salt: string
}

function utf8(value: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(value) as Uint8Array<ArrayBuffer>
}

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

/** Random, URL-safe salt. Uses the platform CSPRNG. */
export function newSalt(bytes = 16): string {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return toHex(buf)
}

/**
 * Compare two hex digests without short-circuiting on the first difference.
 * Not a substitute for a real constant-time primitive, but it removes the
 * trivial early-exit leak.
 */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * The v2 digest: one salted SHA-256. Kept for verifying credentials created
 * before this module existed — never used to create new ones when WebCrypto
 * is available.
 */
export async function legacyDigest(secret: string, salt: string): Promise<string> {
  const material = `${salt}:${secret}`
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', utf8(material))
    return toHex(new Uint8Array(digest))
  }
  // Non-secure context (e.g. opening the build from disk). Demo only.
  let h = 0
  for (let i = 0; i < material.length; i++) h = (h * 31 + material.charCodeAt(i)) | 0
  return `fallback_${(h >>> 0).toString(16)}`
}

async function pbkdf2Digest(
  secret: string,
  salt: string,
  iterations: number,
): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  try {
    const key = await crypto.subtle.importKey('raw', utf8(secret), 'PBKDF2', false, [
      'deriveBits',
    ])
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: utf8(salt), iterations, hash: 'SHA-256' },
      key,
      256,
    )
    return toHex(new Uint8Array(bits))
  } catch {
    return null
  }
}

/** True when a stored verifier already uses the current format. */
export function isCurrentHash(stored: string | undefined): boolean {
  return Boolean(stored && stored.startsWith(`${PBKDF2_PREFIX}$`))
}

/** Create a verifier for a new or changed credential. */
export async function createSecret(secret: string, salt = newSalt()): Promise<SecretVerifier> {
  const digest = await pbkdf2Digest(secret, salt, PBKDF2_ITERATIONS)
  if (digest) return { hash: `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${digest}`, salt }
  // No WebCrypto: fall back to the legacy digest so the demo still works.
  return { hash: await legacyDigest(secret, salt), salt }
}

/** Check a supplied credential against a stored verifier. */
export async function verifySecret(
  secret: string,
  salt: string | undefined,
  stored: string | undefined,
): Promise<boolean> {
  if (!stored || !salt) return false

  if (stored.startsWith(`${PBKDF2_PREFIX}$`)) {
    const [, rawIterations, digest] = stored.split('$')
    const iterations = Number(rawIterations)
    const candidate = await pbkdf2Digest(
      secret,
      salt,
      Number.isFinite(iterations) && iterations > 0 ? iterations : PBKDF2_ITERATIONS,
    )
    return candidate !== null && constantTimeEqual(candidate, digest ?? '')
  }

  return constantTimeEqual(await legacyDigest(secret, salt), stored)
}
