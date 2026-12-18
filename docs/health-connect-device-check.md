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

## Known state (say this when you report back)

- **Check 5 cannot pass yet.** The privacy-policy URL is an M0 placeholder: `health_privacy_policy_url`
  in `frontend/android/app/src/main/res/values/strings.xml` is empty. With an empty URL the rationale
  screen shows the text but no link button. M0 must supply the URL before check 5 can pass.
- The statuses for checks 2a/2b depend on how the Android build reports a missing or old provider. These
  are not verified on real hardware yet, which is what this check is for.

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

## M6 UI flows (owner's phone only; not claimed by CI)

| # | Flow | Expected |
|---|------|----------|
| 6 | Health page on a device with Health Connect and granted types | Steps, sleep and heart rate show values, or "—" where there is no data. A 0 total shows "0" |
| 7 | Health page with one type denied | That card shows "Not shared", and no "0" |
| 8 | Settings → Health → Sync now, with a backfill of more than one page | The status shows the page count, and Cancel stops it. Nothing is committed on cancel |
| 9 | Sync now while a pass is already running | The status shows the queued position or "Another sync is running", not a spinner that never ends |
| 10 | Erase my health data | A confirmation says it cannot be undone and that Health Connect is not changed. On success the message says the data was erased from our servers |
| 11 | Privacy policy link | Shows once the M0 URL is set in `frontend/src/health/healthConfig.ts`; until then the page says it is not available yet |
| 12 | `navigator.locks !== undefined` on the device | `true`. If `false`, Health sync is unavailable and the Health page says so |

Do not claim any of 6–12 from CI. Each needs the owner's phone and a result line.
