import { describe, expect, it } from 'vitest'
import {
  createSecret,
  isCurrentHash,
  legacyDigest,
  newSalt,
  verifySecret,
} from '@/store/credentials'

/**
 * These are the guarantees the product makes about credentials. If any of
 * them regress, the README/docs claims about PIN handling are untrue again.
 */
describe('credential hashing', () => {
  it('stores a PBKDF2 verifier, never the secret', async () => {
    const { hash, salt } = await createSecret('4821')
    expect(hash.startsWith('pbkdf2$')).toBe(true)
    expect(hash).not.toContain('4821')
    expect(salt).toHaveLength(32)
    expect(isCurrentHash(hash)).toBe(true)
  })

  it('accepts the right secret and rejects the wrong one', async () => {
    const { hash, salt } = await createSecret('4821')
    await expect(verifySecret('4821', salt, hash)).resolves.toBe(true)
    await expect(verifySecret('4822', salt, hash)).resolves.toBe(false)
    await expect(verifySecret('', salt, hash)).resolves.toBe(false)
  })

  it('gives every credential its own salt', async () => {
    const a = await createSecret('4821')
    const b = await createSecret('4821')
    expect(a.salt).not.toBe(b.salt)
    // Same secret, different salt => different verifier.
    expect(a.hash).not.toBe(b.hash)
    // ...and neither verifier validates against the other's salt.
    await expect(verifySecret('4821', a.salt, b.hash)).resolves.toBe(false)
  })

  it('still verifies a legacy v2 digest so migrated stores keep working', async () => {
    const salt = 'robohub-demo-salt'
    const legacy = await legacyDigest('Admin@123', salt)
    expect(isCurrentHash(legacy)).toBe(false)
    await expect(verifySecret('Admin@123', salt, legacy)).resolves.toBe(true)
    await expect(verifySecret('wrong', salt, legacy)).resolves.toBe(false)
  })

  it('refuses to verify when the salt or verifier is missing', async () => {
    const { hash } = await createSecret('4821')
    await expect(verifySecret('4821', undefined, hash)).resolves.toBe(false)
    await expect(verifySecret('4821', newSalt(), undefined)).resolves.toBe(false)
  })

  it('produces a fresh salt on demand', () => {
    expect(newSalt()).not.toBe(newSalt())
  })
})
