# NutriTrack v5 UI Screenshot Evidence

- Viewport: `400×872` px (DPR 1, mobile emulation, timezone `Europe/Amsterdam`, mock clock `2026-12-22T08:39:00Z`).
- Data: synthetic fixtures loaded from `spec/fixtures.json` via browser `window.fetch` interception inside [capture-v5.mjs](capture-v5.mjs). Zero mock data shipped inside `frontend/dist`.
- Reproduce: `node docs/evidence/v5-ui/capture-v5.mjs` (uses existing `APP_URL` if set, otherwise starts Vite dev server automatically).
- Themes captured: day, dark.
- Total screens in index: 34 (68 PNGs on disk).

## Screen index (state → route → screenshots)

| State | Domain | Title | Route | Interaction / Notes | Day (400×872) | Dark (400×872) |
|---|---|---|---|---|---|---|
| `s10` | Today | Today | `/today` | None | [s10-today.png](day/s10-today.png) | [s10-today.png](dark/s10-today.png) |
| `s11` | Nutrition | Nutrition | `/diary?date=2026-12-22` | None | [s11-nutrition.png](day/s11-nutrition.png) | [s11-nutrition.png](dark/s11-nutrition.png) |
| `s13` | Nutrition | Add food | `/lookup?meal=SNACK` | Default barcode/add-food mode | [s13-add-food.png](day/s13-add-food.png) | [s13-add-food.png](dark/s13-add-food.png) |
| `s58` | Nutrition | Food search | `/lookup?mode=search&meal=SNACK` | Search "Greek yogurt" and submit | [s58-food-search.png](day/s58-food-search.png) | [s58-food-search.png](dark/s58-food-search.png) |
| `s14` | Nutrition | Food details | `/products/prod-greek-yogurt?meal=SNACK` | Set serving 150 g | [s14-food-details.png](day/s14-food-details.png) | [s14-food-details.png](dark/s14-food-details.png) |
| `s32` | Nutrition | Snack added | `/products/prod-greek-yogurt?meal=SNACK -> /diary` | Add 150 g Greek yogurt to Snacks (shows undo banner + 1354 kcal) | [s32-snack-added.png](day/s32-snack-added.png) | [s32-snack-added.png](dark/s32-snack-added.png) |
| `s15` | Nutrition | Daily nutrients | `/nutrition/nutrients?date=2026-12-22` | None | [s15-daily-nutrients.png](day/s15-daily-nutrients.png) | [s15-daily-nutrients.png](dark/s15-daily-nutrients.png) |
| `s1` | Training | Training | `/training` | None | [s01-training.png](day/s01-training.png) | [s01-training.png](dark/s01-training.png) |
| `s2` | Training | Push day | `/training/session` | Top of active workout session | [s02-push-day.png](day/s02-push-day.png) | [s02-push-day.png](dark/s02-push-day.png) |
| `s3` | Training | Log bench press | `/training/session` | Scrolled to Bench press set logging rows (shared route with s2) | [s03-log-bench-press.png](day/s03-log-bench-press.png) | [s03-log-bench-press.png](dark/s03-log-bench-press.png) |
| `s4` | Training | New plan | `/training/plans/new` | None | [s04-new-plan.png](day/s04-new-plan.png) | [s04-new-plan.png](dark/s04-new-plan.png) |
| `s5` | Training | Edit workout | `/training/plans/plan-1` | None | [s05-edit-workout.png](day/s05-edit-workout.png) | [s05-edit-workout.png](dark/s05-edit-workout.png) |
| `s6` | Training | Add exercises | `/training/exercises` | None | [s06-add-exercises.png](day/s06-add-exercises.png) | [s06-add-exercises.png](dark/s06-add-exercises.png) |
| `s16` | Training | Filter by muscle | `/training/exercises` | Click "Chest" muscle filter chip (inline chips, no modal) | [s16-filter-by-muscle.png](day/s16-filter-by-muscle.png) | [s16-filter-by-muscle.png](dark/s16-filter-by-muscle.png) |
| `s7` | Training | Bench press details | `/training/exercises/bench-press` | Top: artwork, equipment chips, muscle map & legend | [s07-bench-press-details.png](day/s07-bench-press-details.png) | [s07-bench-press-details.png](dark/s07-bench-press-details.png) |
| `s18` | Training | Bench press history | `/training/exercises/bench-press` | Scrolled to Personal best & history section (shared route with s7) | [s18-bench-press-history.png](day/s18-bench-press-history.png) | [s18-bench-press-history.png](dark/s18-bench-press-history.png) |
| `s8` | Training | Workout summary | `/training/summary/sess-push-1` | None | [s08-workout-summary.png](day/s08-workout-summary.png) | [s08-workout-summary.png](dark/s08-workout-summary.png) |
| `s9` | Training | Workout history | `/training/history` | None | [s09-workout-history.png](day/s09-workout-history.png) | [s09-workout-history.png](dark/s09-workout-history.png) |
| `s17` | Training | Weekly muscle coverage | `/training/coverage?weekStart=2026-12-21` | None | [s17-weekly-muscle-coverage.png](day/s17-weekly-muscle-coverage.png) | [s17-weekly-muscle-coverage.png](dark/s17-weekly-muscle-coverage.png) |
| `s12` | Health | Health summary | `/health?date=2026-12-22` | None | [s12-health-summary.png](day/s12-health-summary.png) | [s12-health-summary.png](dark/s12-health-summary.png) |
| `s41` | Sleep | Sleep | `/health/sleep?date=2026-12-22` | None | [s41-sleep.png](day/s41-sleep.png) | [s41-sleep.png](dark/s41-sleep.png) |
| `s52` | Sleep | Heart rate overlay at 03:21 | `/health/sleep?date=2026-12-22` | Select Heart tile and click chart at 03:21 (offset 255/478 min) | [s52-heart-rate-overlay-at-03-21.png](day/s52-heart-rate-overlay-at-03-21.png) | [s52-heart-rate-overlay-at-03-21.png](dark/s52-heart-rate-overlay-at-03-21.png) |
| `s59` | Sleep | Movement during sleep | `/health/sleep?date=2026-12-22` | Toggle Movement button ON | [s59-movement-during-sleep.png](day/s59-movement-during-sleep.png) | [s59-movement-during-sleep.png](dark/s59-movement-during-sleep.png) |
| `s57` | Sleep | Sleep-stage breakdown | `/health/sleep/breakdown?date=2026-12-22` | None | [s57-sleep-stage-breakdown.png](day/s57-sleep-stage-breakdown.png) | [s57-sleep-stage-breakdown.png](dark/s57-sleep-stage-breakdown.png) |
| `s43` | Sleep | Sleep debt | `/health/sleep/debt?date=2026-12-22` | None | [s43-sleep-debt.png](day/s43-sleep-debt.png) | [s43-sleep-debt.png](dark/s43-sleep-debt.png) |
| `s42` | Health | Stress while awake | `/health/stress?mode=awake&date=2026-12-22` | None | [s42-stress-while-awake.png](day/s42-stress-while-awake.png) | [s42-stress-while-awake.png](dark/s42-stress-while-awake.png) |
| `s44` | Sleep | Sleep stress | `/health/stress?mode=sleep&date=2026-12-22` | None | [s44-sleep-stress.png](day/s44-sleep-stress.png) | [s44-sleep-stress.png](dark/s44-sleep-stress.png) |
| `s45` | Sleep | Overnight vitals | `/health/vitals/overview?mode=overnight&date=2026-12-22` | None | [s45-overnight-vitals.png](day/s45-overnight-vitals.png) | [s45-overnight-vitals.png](dark/s45-overnight-vitals.png) |
| `s46` | Health | Vitals (latest) | `/health/vitals/overview?mode=latest&date=2026-12-22` | None | [s46-vitals.png](day/s46-vitals.png) | [s46-vitals.png](dark/s46-vitals.png) |
| `s47` | Health | Heart rate | `/health/vitals/heart-rate?date=2026-12-22` | None | [s47-heart-rate.png](day/s47-heart-rate.png) | [s47-heart-rate.png](dark/s47-heart-rate.png) |
| `s48` | Health | Heart rate variability | `/health/vitals/hrv?date=2026-12-22` | None | [s48-heart-rate-variability.png](day/s48-heart-rate-variability.png) | [s48-heart-rate-variability.png](dark/s48-heart-rate-variability.png) |
| `s49` | Health | Blood oxygen | `/health/vitals/spo2?date=2026-12-22` | None | [s49-blood-oxygen.png](day/s49-blood-oxygen.png) | [s49-blood-oxygen.png](dark/s49-blood-oxygen.png) |
| `s50` | Health | Respiratory rate | `/health/vitals/respiratory-rate?date=2026-12-22` | None | [s50-respiratory-rate.png](day/s50-respiratory-rate.png) | [s50-respiratory-rate.png](dark/s50-respiratory-rate.png) |
| `s51` | Health | Temperature | `/health/vitals/temperature?date=2026-12-22` | None | [s51-temperature.png](day/s51-temperature.png) | [s51-temperature.png](dark/s51-temperature.png) |

## Known route / state notes (baseline)

- `s3` ("Log bench press") currently shares `/training/session` with `s2` ("Push day") — the active workout renders all exercises in one scrollable page rather than per-exercise screens.
- `s16` ("Filter by muscle") currently uses inline filter chips on `/training/exercises` rather than a separate picker sheet.
- `s18` ("Bench press history") currently shares `/training/exercises/bench-press` with `s7` ("Bench press details") — history & PB trend chart sit below the muscle map.
- `s59` ("Movement during sleep") reference is in `walkthrough.pdf` (dark p. 17 / day p. 104); no standalone PNG in `reference/day|dark/`.
- Production screens keep real API wiring and honest empty states; mocks exist only in `capture-v5.mjs`.
