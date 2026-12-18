# Health Connect device check (M4 real-device proof)

CI builds the debug APK but cannot run it on a phone. These checks need a real device.

## Get the APK

1. Open the latest **CI** run for the `hoodini1122/health-android-plugin` branch (or PR #72) on GitHub.
2. Open the **android (unit tests + debug APK)** job and download the artifact **nutritrack-debug-apk**.
   It contains `app-debug.apk`, signed with the debug keystore.
3. On the phone, allow installs from this source (Settings → Apps → Special access → Install unknown
   apps), then open the APK to install it. Package name: `com.nutritrack.app`.

## Connect a debugger (no adb needed on the desktop)

Debug builds expose the WebView to Chrome:

1. Plug the phone into a computer with Chrome, enable USB debugging, open the app.
2. In Chrome on the computer, open `chrome://inspect/#devices` and click **inspect** on the NutriTrack WebView.
3. In the DevTools console, run the snippets below. Each prints the result the app would show.

## The checks

| # | Device | Run in the console | Expected |
|---|--------|--------------------|----------|
| 1 | Android 14+ (Health Connect built in) | `await Capacitor.Plugins.HealthConnect.getStatus()` | `availability: "available"` |
| 2a | Android 9–13 **without** the Health Connect app | same | `availability: "install_required"` |
| 2b | Android 9–13 with an **old** Health Connect app | same | `availability: "update_required"` |
| 3 | Device with no Health Connect provider (for example Android 8) | same | `availability: "unsupported"` |
| 4 | Any device with Health Connect | `await Capacitor.Plugins.HealthConnect.requestHealthPermissions({ types: ["STEPS","DISTANCE","HEART_RATE","SLEEP_SESSION"] })`, then grant **some** types in the sheet and deny the others | every requested type appears as `GRANTED` or `DENIED`; a denied type is `DENIED`, never missing |
| 4b | same | `await Capacitor.Plugins.HealthConnect.getPermissions()` | matches what was granted in the sheet |
| 5 | Android 13 **and** Android 14 | open the app's Health Connect permissions page (Health Connect → App permissions → NutriTrack) and tap the privacy-policy link | opens the NutriTrack rationale screen |
| 6 | Any device with Health Connect, signed in to a test account with some health data | Settings → Account → **Delete account**. The confirm button stays disabled until you type `DELETE` exactly. Confirm. | the app lands on `/account-deleted`, which says the deletion usually finishes within minutes, that Health Connect may keep showing NutriTrack until the app restarts, and offers **Open Health Connect settings** |
| 7 | Same device, after check 6 | restart the app, then open Health Connect → App permissions → NutriTrack | the permissions are gone (Health Connect applies the revoke fully only after the restart). Before the restart it may still show them: that is expected, not a failure |
| 8 | Same device, after check 6 | open the app again and go to a health screen | every denied card ends with the sentence that access was removed for everyone on the device and that whoever signs in next grants it again |
| 9 | Same device | with Health Connect's access removed, the app's Health screen shows nothing from the deleted account | no value from the deleted account is shown |

Check 6 is the first real run of the deletion flow on a phone. The server side (job, lock, sweep) is covered by the
stack run and the tests, not by these checks. Checks 6 to 9 need a disposable test account, not a real one.

## Known state (say this when you report back)

- **Check 5 cannot pass yet.** The privacy-policy URL is an M0 placeholder: `health_privacy_policy_url`
  in `frontend/android/app/src/main/res/values/strings.xml` is empty. With an empty URL the rationale
  screen shows the text but no link button. M0 must supply the URL before check 5 can pass.
- The statuses for checks 2a/2b depend on how the Android build reports a missing or old provider. These
  are not verified on real hardware yet, which is what this check is for.
- **Checks 6 to 9 have never been run on a device.** The Health Connect revoke, its display after a restart, and
  the settings link are unverified until they are.
- **A crash between the server's 202 and the app's own record of it is not closed.** If the app is killed in that
  moment, the device keeps an unresolved marker and does not clear its health data on its own. The privacy policy
  says this: if health data remains, clearing the app's data removes it. Check the clear-data steps on the device:
  Android: Settings → Apps → NutriTrack → Storage → Clear data; then confirm the health screen is empty and a
  sign-in is needed. Web: clear the site's data in the browser settings.

## Report back

For each check, write the device model, the Android version and PASS, FAIL or NOT RUN, with the console
output pasted. Anything that does not match the expected value is a finding, not a retry.

## Runtime requirement: Web Locks

Health sync requires `navigator.locks` (Web Locks). It is the one lock that keeps two WebViews or tabs from
syncing the same record type at once, and no fallback is used. Web Locks is in Chromium 99 and later, which
covers every Android System WebView shipped since early 2022.

On a WebView without Web Locks, health sync is **unavailable**. The app does not read, upload or commit
anything, and it reports the state `runtime_unsupported` (the pass result's `runtime` field) so the UI can
say so. Check this on the device: in the DevTools console, `'locks' in navigator` must be `true`. If it is
`false`, record the WebView version, and the check is a fail, not a retry.

Add this line to each device check table: `navigator.locks !== undefined`.
