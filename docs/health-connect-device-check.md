# Health Connect device check

CI builds a debug APK and runs unit tests. CI cannot run the app on a phone, so these checks need a real
device. **Nothing in this document is claimed by CI.** Each check needs the owner's device and a result line.

## Build the APK in Android Studio

Build from the health-ui branch, `hoodini1122/health-ui`, at the commit you are testing. That branch has both
the Kotlin plugin (`frontend/android`) and the M6 screens. The plugin branch on its own has no M6 screens, so
checks 6–12 cannot run on an APK built from it.

Requirements:

- **JDK 21.** Kotlin targets JVM 21. In Android Studio: Settings → Build, Execution, Deployment → Build Tools →
  Gradle → Gradle JDK = 21 (the embedded JDK 21 is fine). A JDK 17 build fails on the Kotlin target.
- **Node 22** (for the web bundle) and npm.
- **Android SDK platform 36** (compileSdk and targetSdk are 36). Install it in SDK Manager.
- **minSdk 26** (Android 8.0). A device on Android 7 or older cannot install this APK.
- **Gradle 8.14.3 and AGP 8.13** are pinned in the project. The wrapper downloads Gradle; do not change them.

Steps:

1. Check out `hoodini1122/health-ui` at the commit to test. Note the short SHA; you will report it.
2. In a terminal, from the repository root:
   ```
   cd frontend
   npm ci
   npm run cap:sync        # builds the web bundle into the Android project, then cap sync
   npm run android:open    # opens frontend/android in Android Studio
   ```
   On Windows PowerShell, set the variable first: `$env:CAPACITOR_BUILD="1"; npm run build; npx cap sync android`.
3. In Android Studio, let Gradle sync finish. Then **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   The output is `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. The command-line equivalent,
   from `frontend/android`, is `gradlew.bat assembleDebug` on Windows or `./gradlew assembleDebug` elsewhere.
4. Install on the phone. Either press **Run** with the phone selected (USB debugging on), or copy the APK to
   the phone and open it (allow installs from that source). Package name: `com.nutritrack.app`.

### Reading logs

- The plugin writes **no log lines**. There is no logcat state line to read. Use the DevTools console
  snippets below instead (they print the state the app would show).
- To see the WebView's console in logcat, filter on the tag `Capacitor` (Capacitor forwards console output
  under its own tags). This is not verified on a device here; if the tag shows nothing, use DevTools.

### Debugger (no adb needed)

1. Plug the phone into a computer with Chrome, enable USB debugging, open the app.
2. In Chrome on the computer, open `chrome://inspect/#devices` and click **inspect** on the NutriTrack WebView.
3. Run the snippets in the DevTools console. Each prints the state the app would show.

## Numbered checklist

Mark each box once, and write the device model and Android version next to it. PASS, FAIL or NOT RUN. Paste the
console output for every check you ran. A value that differs from the expected one is a **FAIL**, not a retry.

**Device column** names what the check needs. A check that needs a device you do not have is NOT RUN, not PASS.

| # | Device needed | Run in the DevTools console | Expected | Result |
|---|---|---|---|---|
| 1 | Android 14+ phone (Health Connect built in) | `await Capacitor.Plugins.HealthConnect.getStatus()` | `availability: "available"` | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 2a | Android 9–13 phone **without** the Health Connect app | same | `availability: "install_required"` | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 2b | Android 9–13 with an **old** Health Connect app. Hard to set up: the Play Store updates it, so this may stay NOT RUN | same | `availability: "update_required"` | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 3 | A device with no Health Connect provider (Android 8.0, or an Android 8 emulator without it) | same | `availability: "unsupported"` | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 4 | Any phone with Health Connect | `await Capacitor.Plugins.HealthConnect.requestHealthPermissions({ types: ["STEPS","DISTANCE","HEART_RATE","SLEEP_SESSION"] })`, then grant **some** types in the sheet and deny the others | every requested type is `GRANTED` or `DENIED`; a denied type is `DENIED`, never missing | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 4b | same as 4 | `await Capacitor.Plugins.HealthConnect.getPermissions()` | matches what was granted in the sheet | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 5 | Android 13 **and** Android 14 (two phones, or one per version) | open the app's Health Connect permissions page (Health Connect → App permissions → NutriTrack) and tap the privacy-policy link | opens the NutriTrack rationale screen | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 6 | Phone with Health Connect and granted types, with data | open the Health page | Steps, sleep and heart rate show values, or "—" where there is no data. A 0 total shows "0" | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 7 | Phone with one type denied | open the Health page | that card shows "Not shared", and no "0" | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 8 | Phone with a backfill of more than one page | Settings → Health → Sync now | the status shows the page count; Cancel stops it; nothing is committed on cancel | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 9 | Phone with a pass already running | Sync now while a pass runs | the status shows the queued position or "Another sync is running", not a spinner that never ends | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 10 | Phone with synced data | Settings → Health → Erase my health data, confirm | the confirmation says it cannot be undone and that Health Connect is not changed; on success the message says the data was erased from our servers; the dashboard stays empty afterwards | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 11 | Phone, after `PRIVACY_POLICY_URL` is set to the live policy URL (see below) | Settings → Health → Privacy policy link, and the privacy button on the Health Connect rationale screen | opens the policy page | [ ] PASS [ ] FAIL [ ] NOT RUN |
| 12 | Any phone | `'locks' in navigator` and `navigator.locks !== undefined` | `true`. If `false`, Health sync is unavailable and the Health page says so | [ ] PASS [ ] FAIL [ ] NOT RUN |

### Check 11 is expected to fail on the first pass

The privacy-policy URL is an M0 placeholder: `PRIVACY_POLICY_URL` in `frontend/src/health/healthConfig.ts` and
`health_privacy_policy_url` in `frontend/android/app/src/main/res/values/strings.xml` are both empty. With an
empty URL, the Settings page says the link is not available yet, and the rationale screen shows the text with
no link button. **Check 11 will show FAIL until the URL is filled in. That is the expected result, not a bug.**
Check 5 has the same cause and will also fail until the URL is set.

The URL has one source: `PRIVACY_POLICY_URL` in `frontend/src/health/healthConfig.ts`. `npm run cap:sync` writes it into `health_privacy_policy_url` in `strings.xml`, which the rationale screen reads. `privacyUrl.test.ts` fails if the two differ. The policy text is `docs/privacy-policy.md`. Its placeholders (release date, operator, contact, postal address if required, response time) are not filled in, and check 11 passes only once the constant holds the real, served URL.

### Known state (say this when you report back)

- The statuses for checks 2a, 2b and 3 depend on how the Android build reports a missing or old provider. They
  are not verified on real hardware yet, which is what this check is for.
- 2b and 3 need devices you may not have. Mark them NOT RUN rather than substituting another device.

## Account deletion checks (D1–D4)

These run on the same APK. They were checks 6–9 in the plugin branch's copy of this document. They are numbered
D1–D4 here so they do not clash with the M6 checks above. Use a disposable test account, not a real one.

| # | Device needed | Run | Expected | Result |
|---|---|---|---|---|
| D1 | Any phone with Health Connect, signed in to a test account with some health data | Settings → Account → **Delete account**. The confirm button stays disabled until you type `DELETE` exactly. Confirm. | the app lands on `/account-deleted`, which says the deletion usually finishes within minutes, that Health Connect may keep showing NutriTrack until the app restarts, and offers **Open Health Connect settings** | [ ] PASS [ ] FAIL [ ] NOT RUN |
| D2 | Same device, after D1 | restart the app, then open Health Connect → App permissions → NutriTrack | the permissions are gone (Health Connect applies the revoke fully only after the restart). Before the restart it may still show them: that is expected, not a failure | [ ] PASS [ ] FAIL [ ] NOT RUN |
| D3 | Same device, after D1 | open the app again and go to a health screen | every denied card ends with the sentence that access was removed for everyone on the device and that whoever signs in next grants it again | [ ] PASS [ ] FAIL [ ] NOT RUN |
| D4 | Same device | with Health Connect's access removed, the app's Health screen shows nothing from the deleted account | no value from the deleted account is shown | [ ] PASS [ ] FAIL [ ] NOT RUN |

D1 is the first real run of the deletion flow on a phone. The server side (job, lock, sweep) is covered by the stack
run and the tests, not by these checks.

### Known state for account deletion

- **D1–D4 have never been run on a device.** The Health Connect revoke, its display after a restart, and the settings
  link are unverified until they are.
- **A crash between the server's 202 and the app's own record of it is not closed.** If the app is killed in that
  moment, the device keeps an unresolved marker and does not clear its health data on its own. The privacy policy
  says this: if health data remains, clearing the app's data removes it. Check the clear-data steps on the device:
  Android: Settings → Apps → NutriTrack → Storage → Clear data; then confirm the health screen is empty and a
  sign-in is needed. Web: clear the site's data in the browser settings.


## What the data path does with deletions and edits

Health Connect deletions and edits reach the server only through the change-token path, and only while that
token is valid:

- The plugin reports deleted record ids as `deletions` (`frontend/android/app/src/main/java/com/nutritrack/app/health/HealthConnectPlugin.kt`,
  lines 128–133). Edits arrive as upserts.
- The client sends them in the batch (`frontend/src/health/syncHealth.ts`, `batchesForChanges`).
- The server deletes the matching rows (`services/health-service` `SyncService.java`, lines 246–272).

When the token expires, a resync (backfill) removes records this app uploaded earlier that Health Connect no
longer reports, for the window it reads (at most the last 30 days). Each removal names the `lastModified` the app uploaded,
so the server acts only on that version. Removals that do not fit in one batch are kept on the phone and sent on later
syncs. A kept removal leaves the phone only when the server accepts it, when the same record is uploaded or deleted again,
or when erase clears them. Nothing is dropped by age, size or restart. A deletion during a gap is detected only for
records that started within the last 30 days. v1 assumes one device per user; a second device is not supported.

Daily totals are the other exception: they are re-sent for a 30-day window on every sync, so a total edited or deleted
inside that window is corrected, but an older total is not. Erase is the user's way to clear everything, and it is
device-local: a reinstall or a second phone can bring recent data back.

## Runtime requirement: Web Locks

Health sync requires `navigator.locks` (Web Locks). It is the one lock that keeps two WebViews or tabs from
syncing the same record type at once, and no fallback is used. Web Locks is in Chromium 99 and later, which
covers every Android System WebView shipped since early 2022.

On a WebView without Web Locks, health sync is **unavailable**. The app does not read, upload or commit
anything, and it reports the state `runtime_unsupported` (the pass result's `runtime` field) so the UI can say
so. Check 12 covers this on the device. If `navigator.locks` is undefined, record the WebView version: the check
is a FAIL, not a retry.

## Report back

For each check: the device model, the Android version, the commit SHA you built, PASS / FAIL / NOT RUN, and the
pasted console output. Do not write PASS for a check you did not run.
