import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRIVACY_POLICY_URL } from './healthConfig'

/** The rationale activity reads the Android resource; the Settings link reads the constant. They must match. */
describe('privacy policy URL has one source', () => {
  it('strings.xml health_privacy_policy_url equals PRIVACY_POLICY_URL', () => {
    const xml = readFileSync(resolve(process.cwd(), 'android/app/src/main/res/values/strings.xml'), 'utf8')
    const match = xml.match(/<string name="health_privacy_policy_url">([^<]*)<\/string>/)
    expect(match).not.toBeNull()
    const value = match![1]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    expect(value).toBe(PRIVACY_POLICY_URL)
  })
})
