# T10 · Today and Nutrition review

Compared all 14 [T9 screenshots](../evidence/v5-ui/README.md) at 0b917f1 with their day and dark reference PNGs. Each capture is 400 × 872. State IDs follow spec/screens.json and boards 2, 3 and 7. Targets use spec/tokens.json, spec/BEHAVIOUR.md and the handoff CSS for state-specific dimensions. Simulated system UI is excluded. This review covers rendered fixture states, including the capture-only food images.

**Three states match in both themes.** Four states need changes in at least one theme. Health and Sleep sign-off remains unchanged.

| State | Day | Dark | Findings in priority order |
|---|---|---|---|
| s10 Today | match | match | Ring, goal, macros, planned training, activity and vital summary restored. Minor — fixture banner reads 44 min where board 3 shows 45. Preserve actual plan data in production. |
| s11 Nutrition | match | match | Green summary, Nutrients link, 49-high search with 51-wide scanner and illustrated meal cards are present. Minor — apply the shared diary polish below. |
| s13 Add food | blocking | blocking | B2 in both themes and B4 in dark. Seven foods, selected meal and scan row are present. |
| s14 Food details | match | match | Centred photo, 150 g Snacks portion, 120 kcal, 15/6/4 g macros and fixed Add to snacks action match. Minor — add a subtle grounding shadow to the day photo within the 175 box. |
| s15 Daily nutrients | match | blocking | B4 in dark. Both vitamin and mineral groups, percentages, units and period controls are present. Minor — restore 62-high nutrient rows per #s15 .nutrient and use horizontal sliders for the filter icon. |
| s32 Snack added | blocking | blocking | B1. The updated 1,354 kcal, Undo strip, 225 kcal Snacks subtotal and 150 g yogurt are correct. |
| s58 Food search | blocking | blocking | B3 in both themes. Minor — dark All foods chip should use the reference's muted green #296146 with light text. |

## Blocking changes in priority order

1. **B1 · s32 day and dark.** The bottom of Snacks runs behind the fixed navigation. Its rounded lower edge and the separation before the tabs are lost. Restore the compact saved state from the reference CSS. Use 51-high rows, 9 between meal cards, 60 header height and 13 vertical summary padding for s32. Retain the normal nutrition.mealRowHeight of 59 on s11. Leave the entire card and bottom gap visible above navigation at 400 × 872.
2. **B2 · s13 day and dark.** The kcal column heading sits over the add buttons, roughly 60 px to the right of the values. Right-align it to the same grid column as 120, 105 and the other energy readings. Reserve a separate action column. Use the #s13 .item minimum height of 66, keep 46 thumbnails and remove the stray horizontal rule near the bottom of the viewport.
3. **B3 · s58 day and dark.** The five search rows are compressed to about 64 px each. The result card is about 319 px high against 397 in the reference. Apply the #s58 .found .item minimum of 79 per result, preserving 46 thumbnails, 21 gutters and 358 content width. Keep the recent match separate from results and avoid stretching the normal diary rows.
4. **B4 · s13 and s15 dark.** Recent and Today use the bright primary action fill #75E3AA. Use the reference .dark .greenUI .switch .selected fill #305D46 and text #D8FFE9. Keep layout.segment height 43, radius 14, padding 4 and selected radius 10. Preserve the bright primary action on s14.

**Minor · s11 and s32, both themes.** The hero kcal number is oversized and the macro lines are tight. Use .nutritionPage .numeric 29 with tracking −1.35 and a 13 px goal. Use nutritionHero protein #A7F3B4, carbohydrate #DEF48B and fat #74E5CC for the three dots as well as their progress fills, particularly for contrast on the dark green day hero. Meal padding is 11 top, 15 sides and 7 bottom in the handoff CSS.

Refresh affected states in both themes after shared changes. No application files were changed in this review.

**Overall Today and Nutrition verdict — not accepted.**
