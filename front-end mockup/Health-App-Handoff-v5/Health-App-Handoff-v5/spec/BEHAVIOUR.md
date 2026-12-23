# Screen behaviour and implementation notes

The screen IDs below match [screens.json](screens.json). Board references are one-based. The first table is a visual index. Later sections distinguish the design from suggested handling for conditions the boards do not show.

| Board | Left | Middle | Right |
| --- | --- | --- | --- |
| 1 | s41 Sleep | s52 Heart rate overlay | s57 Stages |
| 2 | s11 Nutrition | s13 Add food | s14 Food details |
| 3 | s10 Today | s12 Health | s42 Awake stress |
| 4 | s43 Sleep debt | s44 Sleep stress | s45 Overnight vitals |
| 5 | s46 Latest vitals | s47 Heart rate | s48 HRV |
| 6 | s49 Blood oxygen | s50 Respiratory rate | s51 Temperature |
| 7 | s58 Food search | s32 Snack added | s15 Daily nutrients |
| 8 | s1 Training | s2 Workout | s3 Log set |
| 9 | s4 New plan | s5 Edit workout | s6 Add exercises |
| 10 | s16 Muscle filter | s7 Exercise details | s17 Weekly muscle coverage |
| 11 | s8 Summary | s9 Workout history | s18 Exercise history |

## Shared layout and state

- Use the existing screen, route, state and persistence patterns. Create shared components for the date control, metric card, chart axes, five-card vital row, segmented selector, progress bar, muscle map, list row and fixed primary action where useful.
- Use [tokens.json](tokens.json) for the measured reference. At width 400, leave 21 on either side of the main content. Default card radius is 21 with 17 inner padding. Primary actions are 54 high. DM Sans carries headings and large readings. Inter carries labels, units and body text. The reference CSS is available under `reference/source/` for secondary details.
- Use the real platform status and navigation areas. Allow vertical scroll and reserve bottom space for actions. The 872 height includes simulated system UI. Size controls to the platform touch target, expanding the hit area around small glyphs. At normal text size keep all five vital cards on one line. At larger font sizes let the row scroll horizontally if necessary. Keep values, labels and units legible.
- Use one shared theme setting across all four tabs. The sun switches to day and the moon switches to dark. Show this action on the four tab roots and Sleep summary, including its overlay states. Preserve the selected date, chart inspection time, form edits, navigation stack and active workout. Reuse the app’s existing default. If none exists, following system appearance until an explicit selection is a suggested fallback.
- Back should return to the actual origin. Preserve selections when visiting details. The PDF has fixed return paths because it cannot remember its caller. The date affordance should drive the selected day's data. Switching dates must clear any cursor outside the new interval.

## Health, Sleep and vital signs

### Summary and stress

Make Health a summary with sync freshness, last night’s Sleep, current Stress, Latest vitals and Activity. Tapping the Sleep card opens s41. Tapping Stress opens s42. A latest vital opens its metric trend. View all opens s46. Keep steps, active energy and total energy distinct. Use the same activity values on Today.

Share a Stress screen across s42 and s44. Show the selected interval, source score, time series, extrema and time by level. Awake uses the latest score and a separate average. During sleep uses the overnight average and excludes awake intervals. The example uses Low 0–33, Moderate 34–66 and High 67–100. These are sample bands. Use them only for a compatible score definition. Never manufacture a stress score from another metric. Missing stress should leave Sleep usable.

### Sleep summary and debt

| Item | v5 example and rule |
| --- | --- |
| Session | The night ending 22 Dec runs from 23:06 on 21 Dec to 07:04. Elapsed time in bed is 478 min. |
| Time asleep | 462 min from 105 REM + 266 Light + 91 Deep. The 16 awake minutes stay visible. |
| Goal | 462 / 480 min = 96.25% progress. The shown goal is 8 hours. Respect a saved target if available. |
| Efficiency | 100 × 462 / 478 = 96.7% to one decimal. Keep this independent of goal progress. |
| Stage breakdown | Use in-bed time for these four percentages. Awake 3.3%, REM 22.0%, Light 55.6%, Deep 19.0%. The vertical marker shows the previous seven-night average. Rounding can affect the sum. |
| Sleep debt | s43 shows seven nights. Shortfall 115 min minus surplus 24 min gives 91 min. With complete coverage, clamp the sum of daily targets minus observed sleep at zero. Show 54 h 29 min asleep against a 56 h target. |

Use the app’s existing sleep-session rules where available. For the reference, group by local wake date. Compute durations using instants before formatting local clock labels. Avoid double-counting overlapping records. Keep missing or unknown stages explicit. A night without a record must never become eight hours of debt. If the seven-night window is incomplete, show coverage or an unavailable estimate. Do not divide by zero.

### Sleep chart interaction

Use one chart component driven by the sleep session, an optional overlay and a selected instant. The example timeline and all 25 inspection combinations are in [fixtures.json](fixtures.json) under `sleep`.

| Event | Visible result |
| --- | --- |
| Open s41 | Four labelled bands ordered Awake, REM, Light, Deep. Stage widths follow elapsed time. The five cards show overnight averages. |
| Tap Heart, SpO₂, HRV, Resp. or Temp. | Show one overlaid line with its own right axis and unit. Tint and outline the selected card, add a check, and show time, stage and point value under the chart. Retain the averages on the cards. |
| Tap or drag along the plot | Convert the x position to elapsed time. Highlight the nearest valid sample and find the stage covering its timestamp. Support keyboard or accessibility actions to step between readings. |
| Change vital | Replace the line, unit, axis and readout. Preserve the selected instant where coverage allows. At 03:21 Light, switch from 56 bpm to 95% SpO₂ or 58 ms HRV. |
| Tap the selected card again | Clear the overlay and restore the stage-only chart. |
| Toggle Movement | Show relative movement bars in place of the vital line, as in s59. Toggle off to return to stages. Selecting a vital replaces movement. |
| Tap Breakdown | Open s57 with the full timeline, durations, percentages, previous-week markers and the same five-card row. Tapping a card opens that overlay. |
| Tap 7-day debt, Sleep stress or All vitals | Open s43, s44 or s45 for the selected date. |

Compute x from actual elapsed time with one shared time domain. Within each stage, use a start-inclusive, end-exclusive interval. Draw the stage fills below the line, a contrasting line halo, a vertical cursor and a visible sample point. Keep the line scale separate from the categorical stage axis. The PDF has five touch zones for demonstration. The application should support the real series and leave gaps across missing intervals. Use a summary or table as an accessible alternative. Colour alone cannot communicate selection or stage.

### Vitals

The same detail component handles latest readings and sleep averages. Keep the selected metric when switching between them. The 7-day trend link opens the individual metric page. Overlay on sleep stages opens the matching chart for that night. A trend screen compares morning readings with sleep averages using a solid line and a dashed line, then shows last night’s graph and summary.

| Metric | Latest state | Overnight state | Trend | Example latest / overnight |
| --- | --- | --- | --- | --- |
| Heart rate | s46 | s45 | s47 | 72 / 54 bpm |
| Blood oxygen | s84 | s80 | s49 | 98 / 97% |
| Heart rate variability | s85 | s81 | s48 | 58 / 64 ms |
| Respiratory rate | s86 | s82 | s50 | 14.8 / 13.6 breaths/min |
| Temperature | s87 | s83 | s51 | 36.6 / 36.3 °C |

Keep the measurement definition, timestamp, unit and source. Do not substitute resting heart rate for the overnight average or a temperature delta for an absolute reading. Keep units consistent with the user's preferences. Plot only samples for the chosen interval. If a data source provides an aggregate without a series, display the aggregate and disable the overlay with an explanation.

## Today and Nutrition

- Today shows food energy against the goal, remaining energy, macros, today’s planned workout, activity and a vital summary. Make the cards lead into the existing features. The sample shows 2,200 − 1,234 = 966 kcal remaining. Preserve the existing goal policy and avoid counting active energy twice.
- Nutrition uses a green summary with protein, carbohydrate and fat progress, search, scan and meal lists. Select the destination meal before logging. Retain the meal when moving through Recent, Favourites, My foods, search results and serving entry.
- Search by name or brand. Barcode controls in the PDF jump directly to a known result. In the app, reuse the real scanner and lookup. Offer name search if the camera is unavailable, permission is declined or there is no match.
- Changing amount or serving unit updates energy and nutrients from the actual food data. Keep full precision until display. Save once and update the meal, daily totals and Today. Undo must remove only the newly added entry. Failed saves should leave the entered portion available to retry.
- s15 groups vitamins and minerals with quantities, units, goals and progress. Respect the product’s definitions for daily and longer periods. The sample list is illustrative. Preserve all supported nutrients, including those absent from the sample. Missing nutrient amounts are unknown.

## Training

Preserve existing functionality first. Fill any actual gaps in the following paths.

1. Choose a plan or create one with name, start date, duration, training days and weekly sessions. Edit exercise order, equipment, sets, reps and rest. Filter the library by muscle and equipment. Keep selections when filters change.
2. Show primary and supporting muscles on front and back diagrams with a text legend. Use the real exercise catalogue. On the weekly coverage view count planned primary sets once per exercise according to the existing policy. Keep secondary involvement visible in exercise details. The example uses 3, 6 and 9+ set colours.
3. In a session, use editable load and rep fields per set. Support completion, undo, add set, rest timer, +15 seconds, skip and next exercise. Keep the session when opening exercise details. Persist progress and derive timer remaining from elapsed time across backgrounding. Follow existing behaviour for unfinished sessions.
4. Finish once. Update summary, personal bests, workout history and per-exercise history. Keep completed work distinct from weekly planned sets. In the example, weights marked per hand count both dumbbells. Preserve the actual product's load convention.

## Integration decisions to verify in the repository

| Check | Suggested fallback when unsupported |
| --- | --- |
| Existing data owners, source timestamps, units, sync and deduplication | Adapt existing models at the UI boundary. Report the exact missing field. Avoid inventing endpoints or changing service contracts for visual parity. |
| Health Connect permission state and available records per metric | Present partial results independently. Offer the existing connection or permission action for the missing data. Keep stale data labelled with its last sync time. |
| Stage overlap, naps, offsets, missing nights and duplicate sessions | Reuse current aggregation policy. Use elapsed instants and record uncertainty instead of filling gaps. |
| Stress, movement, temperature type and HRV measurement definition | Show unavailable or the source’s own accurate label. Do not derive unsupported values from unrelated data. |
| Loading, empty, offline, retry and mutation failure | Preserve valid content and in-progress edits. Avoid duplicate adds, set completions or workout saves after a retry. |
| Logging and diagnostics | Use synthetic fixtures for screenshots. Keep personal readings and credentials out of diagnostics and deliverables. |
