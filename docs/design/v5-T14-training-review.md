# T14 · Training and Food search review

Reviewed [T13 evidence](../evidence/v5-ui/README.md) at cebed46. All 26 captures measure 400 × 872. Compared day and dark pairs with the v5 references for boards 8–11 and 7 using spec/screens.json, spec/BEHAVIOUR.md, spec/tokens.json and the handoff CSS. The dedicated states resolve the route substitutions from [T2](v5-T2-baseline-review.md). This review covers the visual states only. Simulated system bars and live timer drift are excluded.

**Training has two matching states in both themes.** Ten states still have blockers in one or both themes. The s58 dark correction passes.

## Shared blocking changes in priority order

1. **B1 · Exercise art** — s2, s3, s5, s6, s7, s9 and s16 dark, plus s3 and s7 day. The white rounded tiles behind the figures are especially prominent on dark surfaces. Render the existing cutouts directly against the page or card. The reference uses transparent backgrounds on dark .pic elements and active exercise illustrations. Preserve contrast in the figures and layout.training.exerciseThumbnail 51. The large bench press artwork on s3 and s7 should occupy roughly 165 × 150 visible pixels without a bounding square.
2. **B2 · Display titles** — s2, s4, s7, s9, s17 and s18 in both themes. The titles below the detail bar use a smaller scale. Restore DM Sans 35/750 tracking −1.75 per typography.rootTitle, consistent with the handoff h1 rule at −1.7. Preserve the centred 58-high detail bar. Day ink widths measured at 400 px are listed as capture → reference in the table.
3. **B3 · Anatomy cards** — s2, s7 and s16 in both themes. Remove the duplicate key under the diagrams. Retain the labelled muscle list at left on s2 and s7 and the checked muscle chips on s16. The extra key makes s2's card roughly 233 px tall versus 178 in the reference. On s2 and s7 scale the paired figures to approximately 148 px high. On s2, s7, s16 and s17 dark use the contrasting anatomy layers from dark.training, including anatomyBase #49505D, anatomyMuscle #777F8C, anatomyHead #818996 and anatomyStroke #24272E. The current unselected muscle regions blend into the base and heads are pale grey.

## Per-state verdicts

| State | Day | Dark | Changes in priority order |
|---|---|---|---|
| s1 Training | match | match | Pre-start week, 202-high hero, both plans and weekly summary restored. Minor — decrease the hero artwork scale to give the CTA and dumbbell more separation. Match the 35 px Push day title in .hero h2. |
| s2 Push day | blocking | blocking | B1 dark, B2 both (121 → 142), B3 both. Restore the 66 px exercise rows per #s2 .exercise-list .item. Retain five rows above Start workout. |
| s3 Log bench press | blocking | blocking | B1 both. Minor — increase the contrast of inactive progress segments in day. Previous load, 41-high fields, rest strip and Next exercise are present. |
| s4 New plan | blocking | blocking | B2 both (122 → 141). Also restore the pencil beside the plan name and the separating rule below it. Dark selected days use orange instead of the reference light #F3F4F9 with dark text. Minor — align the Legs fixture to 50 min. |
| s5 Edit workout | blocking | blocking | B1 dark. Both themes lack the right-hand overflow glyph on all five exercises and the pencil on the name row. Restore those affordances, the divider above Tuesday and 77 px exercise rows per #s5 .item. Minor — spell out Tuesday. |
| s6 Add exercises | blocking | blocking | B1 dark. Both themes show an unchecked Push-up in the middle of the selected group and extra items running under Done. Stage the reference order with all five checks first, then Push-up and Dumbbell row. Use 68 px rows and a complete rounded list above Done for this preview. Preserve the full production catalogue. |
| s7 Exercise details | blocking | blocking | B1 both, B2 both (165 → 191), B3 both. Put Shoulders and Triceps on separate lines under Secondary. Keep the three steppers and Save exercise. |
| s16 Muscle group | blocking | blocking | B1 dark, B3 both. Restore filled chip surfaces and the 4/4/2 arrangement. Use 32 height, 12 side padding, 7 gap, 12 type and #F1F1F1 / #34353D unselected fill. Keep the selected Chest check and the two selected results. |
| s17 Weekly coverage | blocking | blocking | B2 both (182 → 209), B3 dark palette. Minor — reduce the spacing of the nine weekly bars toward the board and keep all nine rows visible. |
| s8 Workout summary | match | match | Completion card, trophy, delta, muscle bars, activity and Done restored. Minor — warm the dark hero background, use red heart and orange flame icons and enlarge Push day to the reference display scale. |
| s9 Workout history | blocking | blocking | B1 dark, B2 both (218 → 249). Earlier bars blend into the plot in day mode. Use the reference inactive bars #DCDDDF / #50525C instead of base.track #EFEFEE / #3A3B44. Avoid flattening the last three historical values to the same height. Keep the newest bar #FF5B27 / #FF8355 and use 74 px recent workout rows. |
| s18 Exercise history | blocking | blocking | B2 both (165 → 191). Minor — increase vertical padding above the plot and retain the four recent sets and Best marker. |
| s58 Food search | match | match | Dark All foods now samples #75E3AA and the recent add control #235A42. Minor — the day recent add button changed to pale green. Restore its solid day.nutrition.action #0D794D fill with #FFFFFF glyph, leaving dark intact. |

Recheck both themes after shared changes. Health and Nutrition sign-offs stand. No application files were changed in this review.

**Overall Training verdict — not accepted.**
