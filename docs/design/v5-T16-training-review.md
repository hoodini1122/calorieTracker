# T16 · Training and evidence audit

**32 of 34 states match in both themes.** The remaining issue is the size of the central bench press illustration on s3 and s7. This is the outstanding part of [T14 B1](v5-T14-training-review.md). B2 and B3 are closed.

At 6f4a62b I compared the 24 Training and two s58 captures with the corresponding v5 day and dark PNGs for boards 8–11 and 7. The review follows spec/screens.json, spec/tokens.json and spec/BEHAVIOUR.md. I excluded simulated system bars and live timer drift.

## Blocking · s3 and s7 · day and dark

The white backgrounds are gone. The visible athlete, bar and bench still occupy about 62% of the reference bounding area. This leaves excess space around the focal illustration and pulls the set table and muscle card upward. The numbers below measure the visible artwork at native resolution, excluding transparent padding. The measurement isolates pixels differing by over 40 red-channel levels from the page background inside the illustration region.

| State | Theme | Capture | Reference |
|---|---|---|---|
| s3 | day | 131 × 124 | 168 × 159 |
| s3 | dark | 131 × 123 | 169 × 158 |
| s7 | day | 131 × 124 | 166 × 157 |
| s7 | dark | 131 × 123 | 165 × 156 |

Increase only the large exercise illustration by about 27% at 400 px width, preserving aspect ratio and transparent edges. Centre the visible figure near x=200 and allow enough vertical space for the larger image. Keep the 51 px layout.training.exerciseThumbnail on list rows, 41 px training fields and 54 px primary action. Recheck that the timer and steppers remain clear of the fixed action. No change needed to live elapsed time or rest logic.

## Per-state verdicts

| State | Day | Dark | Verification |
|---|---|---|---|
| s1 Training | match | match | Week, 202-high hero, two plans and weekly summary retained. |
| s2 Push day | match | match | Title, compact anatomy card, five transparent exercise thumbnails and Start workout restored. |
| s3 Log bench press | blocking | blocking | Illustration size above. Progress, set grid, rest controls and Next exercise match. |
| s4 New plan | match | match | Title, edit affordance, weekday selection and four sessions restored. |
| s5 Edit workout | match | match | Pencil, weekday divider, handles and five overflow controls visible. |
| s6 Add exercises | match | match | Five checks followed by two unselected exercises. List ends above Done. |
| s7 Exercise details | blocking | blocking | Illustration size above. Title, separate secondary labels, muscle map and steppers match. |
| s16 Muscle group | match | match | Filled 4/4/2 chip layout, Chest selection and three results restored. |
| s17 Weekly coverage | match | match | Title scale, contrast, legend and nine proportional bars restored. |
| s8 Workout summary | match | match | Completion card, trophy, muscle bars and activity accents match. |
| s9 Workout history | match | match | Six distinct weekly bars and four recent rows restored in both themes. |
| s18 Exercise history | match | match | Display title, six-point plot and four recent sets match. |
| s58 Food search | match | match | Solid green day add button restored. Dark chip and plus treatment retained. |

## Evidence audit

The [index](../evidence/v5-ui/README.md) contains all 34 expected state IDs and routes. Both linked PNGs for every state are tracked, correctly named and 400 × 872. Git comparison confirms all 30 [Health and Sleep captures](v5-T8-health-signoff.md) are unchanged from fe8c925 and the 12 [Today and Nutrition captures](v5-T12-nutrition-signoff.md) outside s58 are unchanged from 124d2e0. Those sign-offs stand. Only the four s3 and s7 captures need replacement if no other shared visuals change.

**Overall v5 verdict — not accepted.**
