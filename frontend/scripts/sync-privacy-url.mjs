// Writes the privacy-policy URL into the Android resource that the rationale activity reads.
// The single source is PRIVACY_POLICY_URL in src/health/healthConfig.ts; edit it there, then run cap:sync.
// privacyUrl.test.ts fails when the resource and the constant differ, so a missed run cannot ship.
import { readFileSync, writeFileSync } from 'node:fs'

const configPath = new URL('../src/health/healthConfig.ts', import.meta.url)
const resourcePath = new URL('../android/app/src/main/res/values/strings.xml', import.meta.url)

const config = readFileSync(configPath, 'utf8')
const match = config.match(/export const PRIVACY_POLICY_URL = '([^']*)'/)
if (!match) throw new Error('PRIVACY_POLICY_URL was not found in healthConfig.ts')
const url = match[1]

const escaped = url.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const tag = /<string name="health_privacy_policy_url">[^<]*<\/string>/
const xml = readFileSync(resourcePath, 'utf8')
if (!tag.test(xml)) throw new Error('health_privacy_policy_url was not found in strings.xml')
writeFileSync(resourcePath, xml.replace(tag, `<string name="health_privacy_policy_url">${escaped}</string>`))
console.log(url ? 'privacy URL written to strings.xml' : 'privacy URL is empty (placeholder); strings.xml written empty')
