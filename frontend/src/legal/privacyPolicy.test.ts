import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The architect-verified digest of the policy. Changing the text requires changing this value on purpose. */
const POLICY_SHA256 = '5ca4dccdcb9687fe8cf4c2a658b5ada5c9cb449ced49b3d11e9c9f9c928f53db'

describe('privacy policy text', () => {
  it('the canonical file under frontend/src/legal is the architect-verified text, byte for byte', () => {
    const bytes = readFileSync(resolve(process.cwd(), 'src/legal/privacy-policy.md'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(POLICY_SHA256)
  })
})
