# v5 redesign — delivery and evidence report

Run R8F1F12F4. Covers themes, navigation, Health and Sleep, Nutrition restyle, the Training domain and the new training-service.

Design sources: `docs/design/v5-architecture.md` (decisions, client/server split, deviations),
`docs/design/health-service-v5-extensions.md`, `docs/design/training-service-contract.md`.

## 1. Changed areas

| Area | Owner task | What changed |
|---|---|---|
| `frontend/src` (design system) | T1 | Day and dark tokens from `spec/tokens.json`, DM Sans and Inter (vendored with licences), Lucide icon licence, global sun/moon toggle (defaults to system appearance until chosen, persisted), shared v5 components, nav Today, Nutrition, Training, Health |
| `frontend/src` (Nutrition) | T5 | Green palette for Today and diary, Nutrition hero, serving preview, undo, scanner with name-search fallback, Daily Nutrients (s15). H, N and T acceptance suites now run in both day and dark themes |
| `frontend/src` (Health, Sleep) | T6 | Health summary, Sleep stages with overlay, movement toggle, breakdown, sleep debt, stress screens, latest / overnight / 7-day vitals pages; pure `sleepStats` and `sleepChart` modules; origin-based back navigation; date kept in the URL |
| `frontend/src` (Training) | T9 | Training hero and plans, plan editor, exercise library, muscle map (front and back), session logging with offline store and rest timer, finish-once summary, history and personal bests; account deletion clears the local workout |
| `frontend/src/legal/privacy-policy.md` | T9 | Workout-data wording (approved by the user, unchanged) and `POLICY_SHA256` |
| `services/health-service` | T3, T15 | Five GET endpoints (`/sleep/nights`, `/sleep/nights/{wakeDate}`, `/vitals/overview`, `/stress`, `/activity/window`), `MOVEMENT` sync type, stress `hrv-hr-v1`. No migration (still V1–V5). Existing endpoints and rollups unchanged |
| `services/training-service` (new) | T4, T14 | Java 21, Spring Boot 4.1.0, `JdbcClient`, Flyway V1 (schema) and V2 (37-exercise catalogue), port 8089, database `training`. Endpoints under `/api/training/**`, internal account-deletion endpoint |
| `services/gateway` | T7 | `/api/training/**` route, training API docs route, aggregated Swagger entry, `TRAINING_SERVICE_URL` in the two Java config classes |
| `services/user-profile-service` | T12 | Account deletion HEALTH step calls health-service, then training-service. No migration (latest V6) |
| `infra/postgres/init`, `docker-compose.yml`, `docker-compose.deploy.yml`, `k8s/base`, `k8s/overlays`, `.github/workflows/ci.yml` | T8 | `training` database, training-service and health-service wiring, gateway and user-profile URLs, CI matrix entry for training-service |
| `k8s/base/diary-service.yaml` | T8 (round 2) | Added `INTERNAL_API_KEY` from `app-secrets`. Without it the diary step of account deletion always answers 401 |
| `k8s/base/user-profile-service.yaml`, `docker-compose.deploy.yml` | T8 (round 2) | Added `AUTH_SERVICE_URL`, `DIARY_SERVICE_URL`, `FOOD_SERVICE_URL`, so the account-deletion steps no longer fall back to localhost (matches `docker-compose.yml`) |
| `docs/railway-deploy.md` | T16 (round 2) | Deploy order now starts with health-service and training-service, with the upgrade note from `v5-architecture.md` section 5 |
| `scripts/seed-health-demo.mjs` | T13 | Eight generated nights with HRV, SpO2, RR, temperature, `MOVEMENT`, resting heart rate, stress check. Synthetic data, used only for local and demo runs |
| `docs/design/*`, `services/*/README.md`, `docs/evidence/v5/*` | T2, T3, T4, T15, T11 | Design documents, service READMEs, and the synthetic-data screenshots (section 4) |
| Mockup folder | none | Not modified. No mockup PDFs, mock data or reference viewer shipped in the app. Screenshots are outside `frontend/` and not in the build output |

## 2. Commands run and results

Environment: Windows 11, Node via `npm.cmd`, Docker Desktop 29.10.2. Java and Maven are not on the host, so Maven ran in `maven:3.9.11-eclipse-temurin-21`. `kubectl` is the Docker Desktop copy.

Final run, on the final files (after T5 and T8 were done):

| Check | Command | Result |
|---|---|---|
| Frontend tests | `npm.cmd test` in `frontend/` | **72 files passed, 456 tests passed, 1 todo** (was 440 before the day/dark runs were added) |
| Frontend build | `npm.cmd run build` (`tsc -b && vite build`) | **Passed**, 505 modules. Chunk-size warning only |
| Compose, full profile | `docker compose --profile full config -q` | Valid |
| Compose, deploy | `docker compose -f docker-compose.deploy.yml config -q` | Valid |
| Kubernetes overlays | `kubectl kustomize k8s/overlays/{local,production,staging,acc-db}` | All four build |
| `INTERNAL_API_KEY` on rendered Deployments | parsed the rendered local, production and staging output | All eight services (auth, user-profile, food-catalog, diary, health, training, nevo, nutrient-enrichment) have the key. `acc-db` is an add-on overlay with only the ACC Postgres, so it has no services by design |

Earlier Maven runs (unchanged since, as the T10 review checked the files and the saved reports):

| Service | Command | Result |
|---|---|---|
| Health service | `mvn -B test` (Testcontainers) | **197 run, 0 failures, 0 errors** |
| Training service | `mvn -B test` (Testcontainers) | **12 run, 0 failures, 0 errors** |
| User profile service | `mvn -B test` (Testcontainers) | **50 run, 0 failures, 0 errors** |
| Gateway | `mvn -B test` | **51 run, 0 failures, 0 errors** |

Maven note: the first Docker runs failed inside Testcontainers (Ryuk and mapped ports at `172.17.0.1` refused). This is local Docker Desktop networking, not a test failure. The final runs used `TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal` and `TESTCONTAINERS_RYUK_DISABLED=true`. Those two variables are not needed on CI.

CI: `.github/workflows/ci.yml` lists `training-service` in the Maven matrix (`services/training-service`).

## 3. Acceptance coverage

Tests are in `frontend/src/pages/health/HealthSleepAcceptance.test.tsx` (H1–H8), `frontend/src/pages/NutritionAcceptance.test.tsx` (N1–N3), `frontend/src/pages/training/TrainingAcceptance.test.tsx` (T1–T3), plus `frontend/src/navigation/AppNavigation.test.tsx`, `frontend/src/theme/theme.test.tsx` and `privacyPolicy.test.ts`. The three acceptance suites use `describe.each(['day', 'dark'])`, so each behaviour runs once per theme. All pass in the final run.

| Item | Covered by | Status |
|---|---|---|
| H1 Health summary (freshness, sleep, stress, 5 vitals, activity, total energy "Not available") | HealthSleepAcceptance H1 | Pass, day and dark |
| H2–H6 sleep fixture (7h42, 96.7%, 96.25%, 1h31 debt), overlay 03:21 Light 56 bpm with tile 54, HRV kept across theme switch, 25 probe combos, tile tap clears overlay, movement toggle | H2–H6 | Pass, day and dark |
| H7 breakdown 478 min; debt 115 − 24 surplus | H7 | Pass, day and dark |
| H8 awake latest 36 vs sleep average 18, 432 low / 30 moderate; latest vs average vs trend | H8 | Pass, day and dark |
| N1–N2a Greek yogurt 150 g at 80 kcal/100 g → Snacks 105→225, daily 1234→1354, macros 89/134/38→104/140/42, Today 846 left, single save | N1 & N2a | Pass, day and dark |
| N2b scanner recognised / cancelled / unmatched | N2b | Pass, day and dark |
| N3 undo restores totals; nutrients grouped with units, targets, progress; unavailable vs measured zero | N3 tests | Pass, day and dark |
| T1 plan create/edit, schedule, sets, reps, rest survive save and reopen; bench press muscles; 60 planned primary sets | T1 | Pass, day and dark |
| T2 third bench set log, undo, recomplete, 1,440 kg subtotal; rest timer survives navigation and theme switch | T2 | Pass, day and dark |
| T3 finished fixture: 15 completed sets, 4,512 kg, one saved session, weekly actuals vs planned | T3 | Pass, day and dark |
| N4/N5/N5b/N6 offline reconcile, closed sessions dropped, deletion clears workout | Training acceptance | Pass |
| Theme toggle persists and defaults to system | theme.test.tsx | Pass |
| Nav order Today, Nutrition, Training, Health | AppNavigation.test.tsx | Pass |

Test fixtures are copies of the values in `spec/fixtures.json` (see section 8). The tests do not import the JSON file.

Architect repro tests (20 throwaway tests in the chat scratch folder, outside the repo) were run by the architect with `TZ=Europe/Amsterdam`. All 20 passed on the code at the T10 review. They are not in the repo.

## 4. Screenshot evidence (synthetic data)

Captured with Chrome headless (puppeteer-core, outside the repo) against the Vite dev server at phone width (390×844, 2× scale). All API responses were mocked in the browser from synthetic fixtures (the Health and Training values in the acceptance tests, a made-up profile and a made-up weight). No real account was used. The images are in `docs/evidence/v5/`, not in `frontend/src`, `frontend/public` or the build output.

| Screen | Day | Dark |
|---|---|---|
| Today | [day-today.png](evidence/v5/day-today.png) | [dark-today.png](evidence/v5/dark-today.png) |
| Nutrition (diary and hero) | [day-nutrition.png](evidence/v5/day-nutrition.png) | [dark-nutrition.png](evidence/v5/dark-nutrition.png) |
| Training hero and plans | [day-training.png](evidence/v5/day-training.png) | [dark-training.png](evidence/v5/dark-training.png) |
| Active workout | [day-training-active-workout.png](evidence/v5/day-training-active-workout.png) | [dark-training-active-workout.png](evidence/v5/dark-training-active-workout.png) |
| Exercise details (muscle map) | [day-training-exercise-detail.png](evidence/v5/day-training-exercise-detail.png) | [dark-training-exercise-detail.png](evidence/v5/dark-training-exercise-detail.png) |
| Plan editor | [day-training-plan-edit.png](evidence/v5/day-training-plan-edit.png) | [dark-training-plan-edit.png](evidence/v5/dark-training-plan-edit.png) |
| Exercise library | [day-training-exercises.png](evidence/v5/day-training-exercises.png) | [dark-training-exercises.png](evidence/v5/dark-training-exercises.png) |
| Workout summary | [day-training-summary.png](evidence/v5/day-training-summary.png) | [dark-training-summary.png](evidence/v5/dark-training-summary.png) |
| Workout history | [day-training-history.png](evidence/v5/day-training-history.png) | [dark-training-history.png](evidence/v5/dark-training-history.png) |
| Weekly coverage | [day-training-coverage.png](evidence/v5/day-training-coverage.png) | [dark-training-coverage.png](evidence/v5/dark-training-coverage.png) |
| Health summary | [day-health.png](evidence/v5/day-health.png) | [dark-health.png](evidence/v5/dark-health.png) |
| Sleep | [day-sleep.png](evidence/v5/day-sleep.png) | [dark-sleep.png](evidence/v5/dark-sleep.png) |
| Sleep with heart-rate overlay | [day-sleep-overlay-heart.png](evidence/v5/day-sleep-overlay-heart.png) | [dark-sleep-overlay-heart.png](evidence/v5/dark-sleep-overlay-heart.png) |
| Sleep breakdown | [day-sleep-breakdown.png](evidence/v5/day-sleep-breakdown.png) | [dark-sleep-breakdown.png](evidence/v5/dark-sleep-breakdown.png) |
| Sleep debt | [day-sleep-debt.png](evidence/v5/day-sleep-debt.png) | [dark-sleep-debt.png](evidence/v5/dark-sleep-debt.png) |
| Stress (awake) | [day-stress.png](evidence/v5/day-stress.png) | [dark-stress.png](evidence/v5/dark-stress.png) |
| Vitals overview | [day-vitals.png](evidence/v5/day-vitals.png) | [dark-vitals.png](evidence/v5/dark-vitals.png) |

Not captured: the Nutrition daily-nutrients view (s15), the Lookup and product pages, the Stress "During sleep" tab, and the Sleep page in the middle of a night with the movement toggle on. All 34 images were captured with the final code. The reference PNGs in the mockup folder were not compared pixel by pixel.

Capture notes:
- The active workout's elapsed time (15:30:44) is computed from the fixture's start time and the real clock, so it is not a product value.
- The pending-update modal is closed before capture (the mock returns "no pending message").

**Visual defect found and fixed in this pass:** on Today in dark theme, the greeting "Good morning, Demo" was dark green on near-black and nearly unreadable, and the "Calories left" label was faint. Frontend changed the dark tokens in `frontend/src/theme/v5-tokens.css` (screen headers, ring labels, diary and scanner text, and the legacy hard-coded colours on Health, Nutrition and Lookup). The dark screenshots were captured again after the fix, and `dark-today.png` and `dark-nutrition.png` now read correctly. The before-fix image is not kept.

## 5. Privacy policy (approved by the user, unchanged)

- File: `frontend/src/legal/privacy-policy.md`
- SHA-256: `5ca4dccdcb9687fe8cf4c2a658b5ada5c9cb449ced49b3d11e9c9f9c928f53db`. It matches `POLICY_SHA256` in `privacyPolicy.test.ts`, which passes.
- Workout-data wording covers what is stored, that it is kept on the server and not written to Health Connect, that a phone copy exists only during a workout, and that the copy is removed on finish, discard and account deletion.
- The app matches it: `productionDeleteDeps.ts` and `healthSyncRuntime.ts` call `clearStoredWorkoutForUser` on account deletion.

## 6. Architect sign-off

- T10 (training-designer): **approved** after two rounds of feedback on the Health, Sleep and Training screens. The architect's final review says all seven re-review defects are fixed and verified. The architect's 20 repro tests pass on the final code.
- The architect did not run the Maven suites. T11 ran them (section 2).
- Minor, not blocking (from the T10 result):
  - (a) After an edit, `PlanEditorPage` does not invalidate `['training','plan',id]`. On a slow connection a quick reopen can show the old plan, and the next save is refused as stale.
  - (b) If the phone holds a closed workout while a different one is active on the server, startup keeps the closed one until the next edit or discard.
  - (c) On the 7-day vitals trend, a single reading with no neighbouring readings draws nothing.

## 7. Stress definition

- Version `hrv-hr-v1`, from `docs/design/health-service-v5-extensions.md` section 6 and decision D9.
- Inputs: HRV and heart rate, both required, plus a personal baseline. If either input is missing, the score is **unavailable** and the reason is shown. It is never reported without input data.
- Bands: Low 0–33, Moderate 34–66, High 67–100.
- Label: "Estimated from heart rate variability and heart rate relative to your recent baseline. Not a medical measure.", not a wearable's own estimate.
- Walking raises heart rate and is not removed from the score unless Health Connect recorded an exercise session.
- **Real users will see stress as unavailable** until the ring exports HRV to Health Connect. Generated data (T13) fills it for demo and test runs only.

## 8. Deviations from v5

| Item | v5 handoff | Implementation |
|---|---|---|
| Stress | Bound to a source score, not derived | Derived as above (D9, user decision) |
| HRV | Shown | Unavailable for real users (no export from the ring). Shown with the last sync time |
| Movement | Toggle with bars | No Health Connect movement type. Unavailable for real users |
| Temperature | Absolute °C | Only absolute `BODY_TEMPERATURE` is read. Skin-temperature deltas are not shown as absolute |
| Total energy | 1,586 kcal | No synced source. Shown as "Not available". Not computed from active energy |
| Active-energy goal | 600 kcal | No stored goal. Shown without a goal |
| Sleep debt | Diary `sleepDebtMin` | Not used on v5 screens. It ignores surplus. The v5 rule (shortfall minus surplus, clamped) is used instead |
| Past-week plans | n/a | Past weeks use the current plan. Plan history is not kept |
| Fixtures | `spec/fixtures.json` | Test files hold copies of the fixture values. They do not import the JSON file |

## 9. Known limitations and data gaps

1. **Offline restart (user decision, out of scope):** opening a saved workout after an offline restart is not supported. The onboarding gate in `App.tsx` is unchanged, so pages show "Failed to fetch" until the connection returns. The local copy is still sent and reconciled once the app has a connection (T9 items 2 and 3).
2. **Starting a workout** needs a connection. Logging after that works offline until it syncs.
3. **Real HRV, stress, movement and total energy** have no source today (section 8).
4. **Screenshot coverage:** the screens listed in section 4 are captured and were checked by eye. The screens listed as not captured have no image.
6. **Maven on Docker Desktop** needed the local Testcontainers workaround in section 2. CI is unaffected.
7. **Three minor points** from the architect's T10 review (section 6) are open.
8. **Account deletion across stacks:** the diary and training steps need `INTERNAL_API_KEY` and the service URLs in each deployed stack. These were fixed in round 2 (section 1). The final check is by rendered manifests and compose config, not by a live deletion.

## 10. Items to verify after release

- The Railway services in `docs/railway-deploy.md`: deploy health-service and training-service before the new user-profile-service (the deploy order was updated in round 2).
- The k8s `postgres-init-scripts` ConfigMap, which is not in the repo, needs the `training` database (and `health`) added by hand. Existing `pgdata` volumes need `CREATE DATABASE training` run by hand.
- Visual check of both themes on a real device before release. The screenshots are from a desktop Chrome at phone width, not a device.
