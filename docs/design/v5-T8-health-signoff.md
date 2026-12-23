# T8 · Health and Sleep sign-off

**15 states match in both themes. Zero blocking gaps.** This sign-off covers the Health and Sleep screenshots at fe8c925 only. Today, Nutrition and Training remain separate reviews.

I compared the 14 changed [evidence captures](../evidence/v5-ui/README.md) at 400 × 872 with the day and dark PNGs for boards 3, 5 and 6. The other 16 screenshots are unchanged from 7925f0d by Git comparison and retain their [T6 verdicts](v5-T6-health-review.md), including s59 from walkthrough pages 104 day and 17 dark. The same screens.json state mapping, tokens.json measurements and BEHAVIOUR.md platform inset treatment apply.

**s12 blocker closed.** The Health heading measures 100 px wide in each capture and each reference, consistent with rootTitle DM Sans 35/750 tracking −1.75. Its visible ink starts one pixel farther right. The Activity card ends cleanly above navigation without a clipped notice or weekday row. The landscape fills the card through the rounded lower corners and the Stress glyph is orange.

| State | Day | Dark | Review evidence |
|---|---|---|---|
| s12 Health | match | match | Heading, overview, activity progress and navigation verified at native size. |
| s41 Sleep | match | match | T6 unchanged. |
| s42 Stress | match | match | Five time labels restored. Minor rounding difference below. |
| s43 Sleep debt | match | match | T6 unchanged. |
| s44 Sleep stress | match | match | T6 unchanged. |
| s45 Overnight vitals | match | match | T6 unchanged. |
| s46 Vitals | match | match | T6 unchanged. |
| s47 Heart rate | match | match | Last night divider removed, 45–75 bpm guides retained. |
| s48 HRV | match | match | Last night divider removed, 45–75 ms guides retained. |
| s49 Blood oxygen | match | match | Last night divider removed, 94–100% guides retained. |
| s50 Respiratory rate | match | match | Last night divider removed, 12.5–15.5 breaths/min guides retained. |
| s51 Temperature | match | match | Last night divider removed, 36.0–36.9 °C guides retained. |
| s52 Heart overlay | match | match | T6 unchanged. |
| s57 Sleep stages | match | match | T6 unchanged. |
| s59 Movement | match | match | T6 unchanged. |

**Minor · s42 day and dark.** The fourth tick displays 08:59 where board 3 rounds 08:59:30 to 09:00. Rounding this display label to the nearest minute would align it. The data interval and five tick positions agree. This difference does not block acceptance.

**Overall Health and Sleep verdict — accepted.**
