import { useSearchParams } from 'react-router-dom'
import * as hc from '../platform/healthConnect'
import { isNativePlatform } from '../platform/native'

/**
 * Public page after a deletion request. Reached without signing in, so it shows nothing about the account.
 *
 * Two states. Normal: the deletion is recorded and this device was cleared. Incomplete (`?local=incomplete`): the
 * deletion is recorded, but this device could not finish clearing its health data, so it may still hold some. The
 * incomplete state is said plainly, because the account is gone on the server while device data may remain.
 *
 * The "[30] days" bound is a placeholder the owner confirms; it is shown in brackets, not filled in.
 */
export default function AccountDeletedPage() {
  const [params] = useSearchParams()
  const incomplete = params.get('local') === 'incomplete'
  const native = isNativePlatform()

  if (incomplete) {
    return (
      <main className="page">
        <h1>Your account was deleted, but this device was not fully cleared</h1>
        <p>
          The deletion is recorded on our servers, so your account cannot be used to sign in while it is in progress. This
          device could not finish clearing NutriTrack&apos;s health data, so it may still contain some.
        </p>
        <p>
          NutriTrack will try to finish the clearing the next time it opens. If this device still holds health data after
          that, clearing this app&apos;s data removes it: on Android, open the app&apos;s settings, choose Storage, then Clear
          data. On the web, clear this site&apos;s data in your browser settings.
        </p>
        <p>
          {native
            ? 'To remove NutriTrack’s access now, open Health Connect settings and revoke it there. If this message is still here after you reopen the app, uninstall and reinstall NutriTrack to clear the data on this device.'
            : 'If this message is still here after you reopen NutriTrack, clear this site’s data in your browser settings to remove what is stored on this device.'}
        </p>
        {native && (
          <button className="btn btn-secondary" type="button" onClick={() => void hc.openHealthConnectSettings()}>
            Open Health Connect settings
          </button>
        )}
      </main>
    )
  }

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
      <p>
        If the app or browser closed before this device finished clearing its health data, NutriTrack will try to finish
        the clearing the next time it opens. If this device still holds health data after that, clearing this app&apos;s
        data removes it: on Android, open the app&apos;s settings, choose Storage, then Clear data. On the web, clear this
        site&apos;s data in your browser settings.
      </p>
      {native && (
        <button className="btn btn-secondary" type="button" onClick={() => void hc.openHealthConnectSettings()}>
          Open Health Connect settings
        </button>
      )}
    </main>
  )
}
