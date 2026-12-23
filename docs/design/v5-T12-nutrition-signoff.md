# T12 · Today and Nutrition sign-off

**Seven states match in both themes. Zero blocking gaps.** All four [T10 blockers](v5-T10-nutrition-review.md) are closed. This verdict covers visual evidence at 124d2e0. Training still needs separate review.

I compared all 14 [captures](../evidence/v5-ui/README.md) at 400 × 872 with the day and dark reference PNGs for boards 2, 3 and 7, following spec/screens.json, spec/tokens.json and spec/BEHAVIOUR.md. The dark s14 PNG is unchanged from T9 and was also inspected. The comparison excludes simulated platform bars and uses the preview food images.

| State | Day | Dark | Verification |
|---|---|---|---|
| s10 Today | match | match | 966 kcal remaining, planned Push day with 45 min, activity and vital summary fit together. |
| s11 Nutrition | match | match | The hero number and macro dots have the intended hierarchy. Search, scan and all three illustrated meal groups fit. |
| s13 Add food | match | match | B2 and B4 closed. The kcal heading aligns with the energy values, seven 66 px rows have separate add buttons and the stray rule is gone. Dark Recent uses the muted green selection. |
| s14 Food details | match | match | The day image has a subtle shadow. Both appearances show 150 g, Snacks, 120 kcal, macros and the fixed Add to snacks action. |
| s15 Daily nutrients | match | match | B4 closed. The dark Today segment uses #305D46 with #D8FFE9 text. The 62 px rows, horizontal sliders and both nutrient groups fit. |
| s32 Snack added | match | match | B1 closed. The compact card shows both snacks, including 150 g yogurt. The entire rounded lower edge clears the tab bar. Updated 1,354 kcal and Undo are visible. |
| s58 Food search | match | match | B3 closed. The five 79 px results are distinct from the recently logged item. Minor dark colour correction below. |

**Minor · s58 dark only.** I incorrectly sampled an antialiased letter edge in T10. The reference chip interior at x=32, y=185 and the handoff CSS selector .dark .greenUI .tag.sel both confirm that All foods should use dark.nutrition.action #75E3AA and onAction #0A2B1D. Restore that treatment from T9. The recently logged plus button uses #235A42 with a light glyph in the reference. Keep the muted selected segments on s13 and s15. This colour difference does not affect the result layout or block sign-off.

**Overall Today and Nutrition verdict — accepted.**
