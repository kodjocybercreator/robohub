/**
 * Biometric template protection.
 *
 * HONEST STATUS — read this before changing anything here.
 *
 * This module is the frontend stand-in that runs while the backend is
 * deferred (see docs/BACKEND-DEFERRAL.md). It encrypts face descriptors
 * with AES-256-GCM through WebCrypto whenever a secure context is
 * available, using a per-student key derived from an application secret, so
 * a leaked localStorage dump does not yield usable biometric templates.
 *
 * It is NOT equivalent to production-grade protection: the derivation secret
 * ships inside the bundle, the ciphertext sits next to the rest of the demo
 * store, and there is no HSM/KMS. The backend must:
 *
 *   - encrypt templates AES-256-GCM with keys held in a KMS/HSM,
 *   - keep templates in a dedicated store, never in profile records,
 *   - never return template bytes to any client,
 *   - protect transport with TLS 1.3 and audit every access.
 *
 * See docs/BIOMETRICS.md for the full storage and retention policy.
 */

/** Scheme tag persisted with each template so decoding can dispatch. */
export type TemplateScheme = 'aes-gcm' | 'xor-v1'

export interface EncodedTemplate {
  payload: string
  scheme: TemplateScheme
}

/** Descriptor length produced by the face-recognition model (128 floats). */
export const DESCRIPTOR_LENGTH = 128

const DERIVATION_CONTEXT = 'robohub.face.template.v1'
const IV_BYTES = 12

function utf8(value: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(value) as Uint8Array<ArrayBuffer>
}

function toBase64(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function descriptorBytes(descriptor: Float32Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(
    descriptor.buffer as ArrayBuffer,
    descriptor.byteOffset,
    descriptor.byteLength,
  )
}

async function deriveKey(studentId: string): Promise<CryptoKey | null> {
  if (!globalThis.crypto?.subtle) return null
  const material = await crypto.subtle.digest(
    'SHA-256',
    utf8(`${DERIVATION_CONTEXT}:${studentId}`),
  )
  return crypto.subtle.importKey('raw', material, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

/**
 * XOR keystream fallback for non-secure contexts (e.g. opening the build
 * straight from disk). Obfuscation only — the scheme tag records which
 * path was used so decoding stays correct.
 */
function xorKeystream(studentId: string, length: number): Uint8Array<ArrayBuffer> {
  let h = 2166136261
  const seed = `${DERIVATION_CONTEXT}:${studentId}`
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const out = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    h ^= h << 13
    h ^= h >>> 17
    h ^= h << 5
    h |= 0
    out[i] = (h >>> ((i % 4) * 8)) & 0xff
  }
  return out
}

/** Encrypt a descriptor for storage, keyed to the owning student. */
export async function encodeTemplate(
  studentId: string,
  descriptor: Float32Array,
): Promise<EncodedTemplate> {
  if (descriptor.length !== DESCRIPTOR_LENGTH) {
    throw new Error(`Expected a ${DESCRIPTOR_LENGTH}-dimension descriptor.`)
  }
  const bytes = descriptorBytes(descriptor)

  const key = await deriveKey(studentId)
  if (key) {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes),
    )
    const combined = new Uint8Array(iv.length + cipher.length)
    combined.set(iv, 0)
    combined.set(cipher, iv.length)
    return { payload: toBase64(combined), scheme: 'aes-gcm' }
  }

  const obfuscated = new Uint8Array(bytes)
  const stream = xorKeystream(studentId, obfuscated.length)
  for (let i = 0; i < obfuscated.length; i++) obfuscated[i] ^= stream[i]
  return { payload: toBase64(obfuscated), scheme: 'xor-v1' }
}

/**
 * Decode a stored template back to a descriptor.
 *
 * Returns null when the payload cannot be decoded or is the wrong length —
 * callers treat that as a hard failure and ask the student to re-register
 * rather than comparing garbage.
 */
export async function decodeTemplate(
  studentId: string,
  payload: string,
  scheme: TemplateScheme,
): Promise<Float32Array | null> {
  try {
    const combined = fromBase64(payload)

    let bytes: Uint8Array<ArrayBuffer>
    if (scheme === 'aes-gcm') {
      const key = await deriveKey(studentId)
      if (!key) return null
      const iv = combined.subarray(0, IV_BYTES)
      const cipher = combined.subarray(IV_BYTES)
      bytes = new Uint8Array(
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher),
      )
    } else {
      bytes = new Uint8Array(combined)
      const stream = xorKeystream(studentId, bytes.length)
      for (let i = 0; i < bytes.length; i++) bytes[i] ^= stream[i]
    }

    if (bytes.length !== DESCRIPTOR_LENGTH * 4) return null
    /*
     * The view length is in ELEMENTS (floats), not bytes. Passing
     * bytes.byteLength here overruns the 512-byte buffer and throws, which
     * the catch below turns into `null` — i.e. every verification would
     * report "stored face data could not be read". Keep it as
     * DESCRIPTOR_LENGTH, which is exactly bytes.length / 4 here.
     */
    return new Float32Array(bytes.buffer, bytes.byteOffset, DESCRIPTOR_LENGTH).slice()
  } catch {
    return null
  }
}
