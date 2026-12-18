import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The architect-verified digest of the policy. Changing the text requires changing this value on purpose. */
const POLICY_SHA256 = 'd855e363a574b7f04e1da4f11fdbeb3063bea967884589d2b76dfbecc55ee54f'

describe('privacy policy text', () => {
  it('the canonical file under frontend/src/legal is the architect-verified text, byte for byte', () => {
    const bytes = readFileSync(resolve(process.cwd(), 'src/legal/privacy-policy.md'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(POLICY_SHA256)
  })
})
