# Implementation acceptance checks

Use the repository's test framework and [fixture data](../spec/fixtures.json). Check both themes. A state ID denotes a reference appearance. The links in the PDF and viewer simulate only selected transitions.

## First review

Run the app with synthetic data. Open Health → Sleep. Show the same night in day and dark mode. Capture s12, s41, s52 and s57 before expanding the visual review. Confirm the five compact overnight cards, readable overlay line, continuous stage bands and accessible values. If an existing flow already meets the criteria, document the result and retain it.

## Behaviour to demonstrate

| ID | Exercise | Expected result |
| --- | --- | --- |
| H1 | Enter Health, open Sleep and return | Health opens on s12. Sleep, stress, all five latest values and activity are present. Back preserves the date and scroll position. |
| H2 | Load the overnight fixture | 7 h 42 min asleep, 7 h 58 min in bed, 8 h goal, 96.7% efficiency and 1 h 31 min debt. The progress bar shows 96.25%. |
| H3 | Select Heart and inspect 03:21 | The readout shows Light and 56 bpm. The Heart tile still shows the 54 bpm overnight average. |
| H4 | Switch to HRV and then change the theme | 03:21, Light and 58 ms remain selected. The HRV tile reads 64 ms. The summary and scroll position stay in place. |
| H5 | Inspect all five probe times for each metric | All 25 combinations match `sleep.probes`. The stage bands retain the same timing. The right axis, cursor and unit follow the active series. |
| H6 | Tap the selected tile again, then toggle movement twice | The vital clears. Relative movement appears and disappears without changing the night's summary. |
| H7 | Open Breakdown, debt and sleep stress | Stages total 478 min. Debt subtracts 24 surplus minutes from 115. During sleep shows an average of 18, with 432 low and 30 moderate minutes. Awake shows latest 36. |
| H8 | Switch between Latest and Sleep averages for each metric, then open its trend | Keep the metric and switch data series. Trend distinguishes morning and overnight values. The overlay action opens the right sleep metric. |
| N1 | Search for Greek yogurt, choose Snacks and enter 150 g at 80 kcal per 100 g | Preview shows 120 kcal. One save changes Snacks from 105 to 225 kcal, daily intake from 1,234 to 1,354 and macros from 89/134/38 g to 104/140/42 g. Today reflects 846 kcal left under the example policy. |
| N2 | Undo the entry. Then exercise the scanner with a test barcode, failed lookup and cancelled camera access | Undo restores all totals. A recognised food opens quantity entry. Cancellation creates no entry. Unmatched codes leave search usable. |
| N3 | Open nutrients for different dates | Show vitamins and minerals with correct units, target and progress. Distinguish an unavailable nutrient from a measured zero. |
| T1 | Create or edit a plan, change days, filter Chest, add and reorder exercises, save and reopen | Schedule, sets, reps and rest survive. Bench press highlights chest and distinguishes shoulders and triceps. The sample plan totals 60 primary sets across the week. |
| T2 | Log the third bench set, undo it, complete it again and inspect details during rest | Completion changes once per action. The example bench subtotal is 1,440 kg. Timer and workout survive navigation, theme switch and backgrounding. |
| T3 | Finish the fixture workout and revisit history | 15 completed sets, 4,512 kg including both dumbbells where marked, and one saved session. Weekly actuals and planned totals remain separate. |

## Resilience and visual review

- Exercise denied or revoked permissions, no sleep, partial stages, missing vitals, stale data and reconnect. Keep available metrics usable. Never substitute sample readings in a production build.
- Test a session crossing midnight and an offset change. Include gaps, duplicate records, unequal sample intervals and a constant series. Avoid duplicate elapsed minutes, division by zero and lines connecting across absent readings.
- Repeat a save after a timeout. Confirm no duplicate meal or workout. If a form cannot be saved, keep the edits and display an actionable retry.
- Compare each relevant screen at 400 × 872 with the PNGs. Ignore OS chrome. Check at a narrow width, a wider handset, with large text and the keyboard open. Verify the last content row is reachable above the action bar. Verify screen-reader names, values, units and selection state. Make chart values accessible without a precision gesture.
- Include before/after evidence for the changed screens, the build and test commands actually run, test results, unverified device flows, remaining gaps and any differences from v5. Keep screenshots synthetic.
