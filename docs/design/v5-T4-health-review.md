# T4 · Health and Sleep re-review

Reviewed [T3 evidence](../evidence/v5-ui/README.md) at 246437f against the [baseline findings](v5-T2-baseline-review.md). All 30 day and dark captures are 400 × 872. Compared both themes side by side against the 28 v5 PNGs and s59 walkthrough pages 104 day and 17 dark. State mapping follows screens.json and boards 1, 3–6. Measurements use tokens.json, BEHAVIOUR.md and the handoff CSS for secondary details. Scope is visible layout and fixture states only.

**Shared mobile shell — match within this domain.** The extra branded bar is gone, dates are inline, appearance controls are on Health and Sleep, and details no longer carry tab navigation. The Health tab remains selected on s12. Keep the 66/61/58 root/Sleep/detail heights and 21 gutters. The simulated status and gesture areas are excluded as specified by BEHAVIOUR.md. No fake platform bars or compensating blank space needed. Other domains still require review.

**Blocking** means a change is required before sign-off. **Match** allows the minor refinements explicitly listed. Apply shared findings below to both themes on each referenced state. Values separated by a slash for colours refer to day and dark respectively.

## Priority 1 · Sleep

**Blocking · S · s41, s52, s59** — The summary strip now has the right metrics but the time-in-bed and debt values render at roughly label size, much smaller than efficiency. Restore DM Sans 20 for the digits, 12.5 for units, tracking −0.6 and 6 top margin per .sl-statrow .clocknum. Separate h and min from the digits in the hero, retaining sleepDuration 36/750, tracking −1.35. Use 0.57em for hero units. Keep the existing 123-high landscape and 22 summary radius. These changes apply equally to both appearances.

| State | Day | Dark | Remaining work in priority order |
|---|---|---|---|
| s41 Sleep | Blocking | Blocking | S. Minor — use the filled heart and waveform HRV glyphs at 18 in the five-card row. Increase stress score to 24 and sparkline height to match the board. Carry this minor fix to s52 and s59. |
| s52 Heart at 03:21 | Blocking | Blocking | S. The cursor, Light, 56 bpm, selected 54 bpm average and separate 48–60 scale now match. Minor — increase the point halo to the visible reference ring, retaining 2.4 line and 5 halo. |
| s59 Movement | Blocking | Blocking | S. Also restore the waveform before Movement and filled purple selected Movement × control (walkthrough fill approximately #674AC6 / #BCA2FF, close to sleep.action #6244C2 / #C6ADFF). The current pale teal control blends with the series. Reserve overlay.movement #008878 / #61E6CC for bars and key. Minor — use the compact dot and Movement intensity caption. |
| s57 Sleep stages | Match | Match | Timeline, percentages, previous-week markers, legend and five cards fit. Minor — reduce the heavy stage labels and tighten vertical row spacing so the card is roughly 16 px shorter. Retain the 10-high bars and 155-high stage plot. |
| s43 Sleep debt | Match | Match | Seven signed bars, total, target and arithmetic restored. Minor — separate digits and units on 1 h 31 min and 54 h 29 min. Leave more space between −36m and day 20. |

## Priority 2 · Health and vitals

| State | Day | Dark | Remaining work in priority order |
|---|---|---|---|
| s12 Health | Blocking | Blocking | Restore the fixture's active 412 of 600 kcal progress and 1,586 kcal total in Activity. Use synthetic values only for preview and preserve unavailable data in production. Steps progress should be green in both themes and active orange. Restore rootTitle DM Sans 35/750 tracking −1.75, 36 duration with separated units, 20.5 activity readings with 11.5 units. Give the landscape card the board's approximately 148 height. Keep the read-only message and week picker below the overview without a partial weekday row behind navigation in the reference viewport. |
| s42 Stress | Blocking | Blocking | Restore the primary score hierarchy. Use .sc-num.large 44/750 with Inter 15/500 for /100, vertically centre Moderate beside 36 and preserve the chart underneath. Current 36 is much smaller and badge aligns to timestamp. Minor — use a round-hour 09:00 tick and normal-weight level rows. Keep accurate source wording. |
| s44 Sleep stress | Blocking | Blocking | Same score and badge correction as s42 for 18 and Low. During sleep still uses the neutral Awake style. Use sleep.action #6244C2 / #C6ADFF and dark purple selected fill #3D335C, 43-high segment, 4 padding, 10 selected radius. Minor — use 01:00, 03:00, 05:00 interior ticks. |
| s45 Overnight vitals | Blocking | Blocking | Apply the s44 purple selected treatment to Sleep averages and the sleep accent to the green moon. Restore right chevrons to trend and overlay rows. Minor — use filled point markers and 48/54/60 ticks for this fixture with round-hour interior labels. |
| s46 Vitals | Match | Match | Latest cards, trace, statistics, both links and Health summary return are restored. Minor — restore both row chevrons, enlarge plot labels and use 60/76/92 and 08:00/09:00 for this fixture. |

## Priority 3 · Trends

**Blocking · T · s47–s51** — The required cards and solid/dashed lines now exist. Weekly axes still use arbitrary tight ranges that magnify fluctuations, especially HRV and temperature. Restore the board's rounded guides for these fixture ranges as listed below, allowing expansion for other data. Enlarge small tick labels and strengthen legend text toward Inter caption 12/500. Restore the full-width Last night sparkline below the stats with a single average guide, no extra left scale or divider, and 23:06, 01:00, 03:00, 05:00, 07:04 labels positioned by elapsed time. The current inset plots show 01:13, 03:21 and 05:28 probe times. Keep real sample times intact. Minor across all five — use subdued purple for the dashed comparison series and secondary text for the Sleep averages link.

| State | Day | Dark | Remaining work in priority order |
|---|---|---|---|
| s47 Heart rate | Blocking | Blocking | T. Replace 48–77 with 45/55/65/75 bpm. Minor — use the pulse-heart glyph. Keep vital.heartRate #E04C61 / #FF7C91. |
| s48 HRV | Blocking | Blocking | T. Replace 48–68 with 45/55/65/75 ms. Minor — use the vertical waveform glyph. Keep vital.hrv #8051CF / #BD9BFF. |
| s49 Blood oxygen | Blocking | Blocking | T. Replace 95–100 with 94/96/98/100%. Keep vital.spo2 #337CE1 / #77BAFF. |
| s50 Respiratory rate | Blocking | Blocking | T. Replace 12.8–15.4 with 12.5/13.5/14.5/15.5. Change brpm to breaths/min beside the reading and both plot headings. Keep vital.respiratoryRate #008F7E / #5DE0C4. |
| s51 Temperature | Blocking | Blocking | T. Replace 36.1–36.8 with 36.0/36.3/36.6/36.9 °C. Keep vital.temperature #EA672C / #FF9C62. |

Three states match in both themes. Twelve states still have blockers in both themes. Recheck all 15 after shared component changes. No application changes were made in this review.

**Overall verdict — not accepted.**
