import * as hc from '../platform/healthConnect'
import { isNativePlatform } from '../platform/native'

/**
 * Public page after a deletion request. Reached without signing in, so it shows nothing about the account. The
 * "[30] days" bound is a placeholder the owner confirms; it is shown in brackets, not filled in.
 */
export default function AccountDeletedPage() {
  return (
    <main className="page">
      <h1>Your account is being deleted</h1>
      <p>
        Your account is being deleted. This usually finishes within minutes and always within [30] days. You have been
        signed out.
      </p>
      <p>
        Health Connect may keep showing NutriTrack as connected until you restart the app. To remove NutriTrack&apos;s access
        now, open Health Connect settings and revoke it there. Data already in Health Connect is not changed.
      </p>
      {isNativePlatform() && (
        <button className="btn btn-secondary" type="button" onClick={() => void hc.openHealthConnectSettings()}>
          Open Health Connect settings
        </button>
      )}
    </main>
  )
}
