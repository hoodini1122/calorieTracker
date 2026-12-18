import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The architect-verified digest of the policy. Changing the text requires changing this value on purpose. */
const POLICY_SHA256 = '8df1283661f3b247f205c185c69454685e0a94bea7eb6b264bbbb7075344032d'

describe('privacy policy text', () => {
  it('the canonical file under frontend/src/legal is the architect-verified text, byte for byte', () => {
    const bytes = readFileSync(resolve(process.cwd(), 'src/legal/privacy-policy.md'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(POLICY_SHA256)
  })
})
