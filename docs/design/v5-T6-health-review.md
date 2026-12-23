# T6 · Health and Sleep round 2

**14 of 15 states match in both themes.** The remaining blocker is confined to s12. The shared mobile shell remains accepted for this domain.

Compared all 30 [T5 captures](../evidence/v5-ui/README.md) at 7925f0d with the 28 day/dark reference PNGs and s59 walkthrough pages 104 day and 17 dark. All screenshots measure 400 × 872. State mapping and visual targets follow spec/screens.json, boards 1 and 3–6, spec/tokens.json and spec/BEHAVIOUR.md. As in [T4](v5-T4-health-review.md), simulated OS bars are excluded. This review covers the captured UI only.

## Remaining corrections in priority order

1. **Blocking · s12 day and dark · Health root heading and first viewport.** The title still renders at Sleep-title scale. At native resolution the reference title spans x=23–122 in each theme. The capture spans x=23–108 day and 23–109 dark, measured on contrasting letter pixels. Restore rootTitle DM Sans 35/750 tracking −1.75 in the 66-high root header. Retain the 21 gutter. A roughly 70 px blank gap follows Activity, then only “Read-only here. The data comes from the” appears above the fixed tabs. Keep that explanatory block together below the initial overview at 400 × 872, accessible by scrolling. Preserve the source message and week picker. Check both themes without adding simulated system bars.
2. **Minor · s12 day and dark.** Extend the Sleep illustration to the rounded lower edge of the card. The current landscape ends in a horizontal seam about 10 px above the bottom. Restore the orange Stress glyph in place of purple. Keep the corrected 110-high vital cards and populated Activity row.
3. **Minor · s47–s51 day and dark.** The restored sparkline widths, labels and guides match. A thin extra rule remains below Last night. Remove that rule while retaining the separators between metrics.
4. **Minor · s42 day and dark.** The chart shows four timestamps. The board uses five at 07:04, 07:42, 08:21, 09:00 and 09:38. Keep the corrected score hierarchy and level rows.

## Per-state verdicts

| State | Day | Dark | Verification |
|---|---|---|---|
| s41 Sleep | match | match | The three summary metrics share the intended hierarchy. Duration, separated units, five cards and stress sparkline are legible. |
| s52 Heart overlay | match | match | Highlighted 03:21 Light, 56 bpm point, 54 bpm average and 48–60 scale are distinct. |
| s57 Sleep stages | match | match | Timeline, four percentages, previous-week markers and compact averages remain visible. |
| s59 Movement | match | match | Waveform, intensity key and filled purple selected control now distinguish selection from teal bars. |
| s43 Sleep debt | match | match | Signed seven-night plot, 1 h 31 min shortfall and 54 h 29 min total retained. |
| s12 Health | blocking | blocking | Activity now shows 412 of 600 kcal and 1,586 kcal total. See items 1 and 2. |
| s42 Stress | match | match | 36/100 and Moderate now align. See minor item 4. |
| s44 Sleep stress | match | match | 18/100 and Low align, with purple During sleep selection and overnight ticks. |
| s45 Overnight vitals | match | match | Sleep averages accent, 48/54/60 trace guides, 54/49/58 statistics and link chevrons restored. |
| s46 Vitals | match | match | Latest selection, 60/76/92 plot and links retained. |
| s47 Heart rate | match | match | 45–75 bpm at 10 bpm intervals and overnight 54/49/58. |
| s48 HRV | match | match | 45–75 ms at 10 ms intervals and overnight 64/58/71. |
| s49 Blood oxygen | match | match | 94–100% at two-point intervals and overnight 97/95/98. |
| s50 Respiratory rate | match | match | 12.5–15.5 with breaths/min beside the value and both charts. |
| s51 Temperature | match | match | 36.0–36.9 °C at 0.3 °C intervals and overnight 36.3/36.1/36.5. |

Recapture both s12 appearances and any states affected by shared changes. The other fourteen verdicts stand for unchanged evidence.

**Overall Health and Sleep verdict — not accepted.**
