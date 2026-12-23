# v5 architecture decisions

Status: accepted, 2026-12-22. Owner: training-designer (architect).

This is the entry point for the v5 redesign. The two contracts it refers to are:

- [training-service contract](training-service-contract.md)
- [health-service v5 extensions](health-service-v5-extensions.md), including the stress rule

"Fixture" means `spec/fixtures.json` in the v5 handoff. If the code has to differ from these documents, add a row to
[Deviations](#7-deviations-and-known-gaps) in the same change. Post the reason on the team board.

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | New `training-service`, database `training`, local port **8089**, `8080` in containers. Gateway path `/api/training/**`, env var `TRAINING_SERVICE_URL`. | Same shape as health-service. 8088 is already used as a web origin in the CORS list. |
| D2 | training-service makes no calls to other services. The client combines training and health data. | No new runtime coupling. Training works when health-service is down. |
| D3 | health-service gets five **new read endpoints** and one new sync record type (`MOVEMENT`). Existing endpoints, fields and rollups do not change. | "Adapt at the UI boundary". Installed APKs keep working. |
| D4 | health-service v5 work adds **no Flyway migration** (latest stays V5). Everything is computed on read. | Local compose points at the ACC copy, which is DML-only. A newer migration fails there until production has it and the next weekly refresh runs. |
| D5 | Account deletion erases training data inside the existing `HEALTH` step of user-profile-service. No new column, no V7. | Same ACC constraint as D4. See section 5. |
| D6 | Every write that a user can repeat carries a client-generated UUID and is idempotent. | "Repeat a save after a timeout. Confirm no duplicate meal or workout." |
| D7 | An in-progress workout is one document owned by the client and saved with a revision number. The rest timer is client-only. | Logging must survive bad gym reception, navigation and backgrounding. |
| D8 | Personal bests, coverage, volume and weekly totals are derived from sets by query. None are stored. | Deleting a workout can never leave a wrong best. |
| D9 | Stress is a derived score, version `hrv-hr-v1`. It needs both HRV and heart rate plus a personal baseline. Otherwise it is unavailable, with a reason. | User decision in the brief. It overrides the handoff's "never manufacture a stress score". |
| D10 | Server returns facts (durations, samples, sets). Client computes ratios, goal progress and debt. | Goals and manual nights live in other services. See section 2. |

## 2. Client/server compute split

Rule of thumb: the server decides **which data counts** and does anything that needs raw rows. The client does
arithmetic that needs a goal, a manual night or a pixel.

| Value | Where | Rule |
|---|---|---|
| Choosing the night, merging fragments, removing overlaps | health-service | Extensions, section 2 |
| In bed, asleep and per-stage durations | health-service | Integer seconds. Stages tile the window exactly |
| Overnight average, min, max per vital | health-service | Mean of raw samples in the window, before thinning |
| Latest reading, morning reading, sleep average per day | health-service | `GET /vitals/overview` |
| Stress slots, average, time by level | health-service | Extensions, section 6 |
| Sleep goal | diary-service (existing) | `wellness.targets.sleepMin`, 480 today. Never hard-code it in a screen |
| Goal progress | client | `asleep / goal`. Text is unclamped, bar width is clamped to 0–100% |
| Efficiency | client | `asleep / inBed`, one decimal. Null if `inBed` is 0 or efficiency is not allowed (below) |
| Stage percentages | client | `stage / inBed`, one decimal, each rounded on its own |
| Previous-week markers | client | Seven wake dates before the selected one: `sum(stage) / sum(inBed)` over nights with usable stages. Null if there are none |
| Sleep debt | client | Section 3 |
| Chart scales, gaps, nearest sample, stage at an instant | client | Section 4 |
| Live workout volume, sets done, rest remaining | client | Same volume formula as the server |
| Finished workout summary, personal bests, history, coverage | training-service | Training contract |
| Average heart rate and active energy of a workout | health-service, combined by the client | `GET /activity/window` |

Put the client arithmetic in pure, separately tested modules (suggested: `frontend/src/health/sleepStats.ts`,
`frontend/src/health/sleepChart.ts`, `frontend/src/training/volume.ts`). Screens and tests must not repeat formulas.

Work in seconds or full precision. Round only when formatting.

## 3. Sleep statistics

Inputs: `GET /api/health/sleep/nights?from=D-7&to=D` (8 dates) and, for dates without a Health Connect night, the
existing diary sleep log for that wake date.

**Source order for one wake date:** Health Connect night, then the longest manual diary log, then missing. A manual
night has a duration only: no stages, no efficiency, no overlay.

**Usable stages:** `asleepBasis = STAGES` and `unknownSec <= 5%` of `inBedSec`. Efficiency, stage percentages and
markers need usable stages. Otherwise show "Partial stage data" and leave them blank.

**Debt** over the seven wake dates ending on D:

```
covered   = nights with usable stages, nights with asleepBasis = SESSION, and manual nights
balance   = sum over covered of (goal - asleep)      // positive = shortfall
debt      = max(0, balance)
shortfall = sum of max(0, goal - asleep)
surplus   = sum of max(0, asleep - goal)
```

| Covered nights | Show |
|---|---|
| 7 | The debt |
| 4–6 | The debt over the covered nights, labelled "n of 7 nights" |
| 0–3 | "Not enough nights", no number |

A missing night adds nothing to asleep, target or debt.

**Expected values (fixture):**

| Value | Expected |
|---|---|
| Asleep / in bed / goal | 462 / 478 / 480 min |
| Goal bar | 96.25% |
| Efficiency | 96.7% |
| Awake / REM / Light / Deep | 3.3 / 22.0 / 55.6 / 19.0% |
| Seven nights | 3269 of 3360 min (54 h 29 of 56 h) |
| Shortfall / surplus / debt | 115 / 24 / 91 min |

The existing `sleepDebtMin` from the diary wellness summary ignores surplus and counts manual logs only. Leave that
field unchanged for compatibility. v5 screens do not read it, so Today and Health cannot show two different debts.

## 4. Sleep chart

**One time domain.** Domain is `[night.start, night.end]` as instants. Stages, the vital line, movement bars, cursor and
axis labels all use the same function `x(t) = (t - start) / (end - start)`. Never position by array index. Format local
clock labels only at the end, with the offsets in the response, so a clock change cannot stretch or repeat minutes.

**Stage at an instant.** The stage whose interval satisfies `start <= t < end`. The single exception is `t = night.end`,
which belongs to the last stage. 

**Inspection.** State is `{ metric | null, movement: boolean, inspectedAt: instant | null }`, held above the theme and the
route so it survives both.

- Tapping or dragging converts x to an instant and snaps to the nearest sample of the active series.
- Changing metric keeps `inspectedAt` and shows the nearest sample of the new series.
- If the nearest sample is further away than the gap limit, show "No reading near 03:21" and keep the instant.
- The readout shows the sample's own time, its stage and its value. The cards keep showing overnight averages.
- Tapping the selected card clears the metric. Selecting a metric turns movement off, and the reverse.
- Changing date clears `inspectedAt` when it falls outside the new domain.

**Gaps.** Break the line between two samples when they are further apart than
`max(15 min, 2.5 x median interval of the series)`. The fixture's 32-minute spacing therefore draws as one line.

**Right axis.** Pad the series min and max by 10%, then round out to a readable step. For a constant series use value ± 1
unit (± 0.5 for temperature). The fixture's `sleepOverlayAxis` is an example, not a constant to ship.

**Movement** is scaled to the night's own maximum and labelled "relative".

## 5. Integration points

### Health Connect exercise records

- Health Connect `EXERCISE_SESSION` records stay in health-service. Training does not import them and they do not count
  towards workouts, volume or coverage.
- Training does not write to Health Connect, so one gym visit may exist in both. The Health activity card uses Health
  Connect only and the Training tab uses training-service only. **Never add the two.**
- The workout summary (s08) calls `GET /api/health/activity/window` for the workout's start and finish. It shows average
  heart rate and active calories when present, and "Not available" otherwise. A failure there never blocks the summary.
- Stress ignores time inside an exercise session. That uses Health Connect sessions only (known limit, section 7).

### Account deletion

user-profile-service deletes per-user data through `InternalDeleteClient`. Training data must be covered:

- training-service exposes `DELETE /internal/users/{userId}/data`, guarded by `X-Internal-Api-Key`, as health-service does.
- The `HEALTH` step calls health-service, then training-service. It completes only when both return 2xx.
- Both deletes are idempotent, so the existing retry works. Jobs that had finished `HEALTH` before the release are covered by
  the final sweep, which runs every step again.
- New property `training-url: ${TRAINING_SERVICE_URL:http://localhost:8089}`.
- **Rollout order:** deploy training-service before this user-profile-service version, or deletions wait and retry.

"Erase health data" in Settings does not erase training data. The privacy policy (`docs/privacy-policy.md` and
`frontend/src/legal/privacy-policy.md`) must mention workout data.

### Gateway

Mirror the health-service entries:

- Routes `training-service` (`/api/training/**`) and `training-api-docs` (`/api-docs/training/**`), plus the Swagger entry.
- `TRAINING_SERVICE_URL` in `ServiceUrlEnvironmentPostProcessor`; `training-service` in both maps of
  `GatewayStartupValidator`. `ROUTE_ENV_VARS` uses `Map.of`, which takes at most ten pairs; seven is fine.
- CORS already allows every method and header needed. No new origin is required.
- `/internal/**` stays blocked.

### Infrastructure

- `infra/postgres/init/01-create-databases.sql`: add `CREATE DATABASE training;`. Existing volumes need it by hand
  (`createdb -U nutritrack training`), as documented for health.
- **docker-compose.yml:** training-service must use the **local `postgres` container**, not the ACC variables. The ACC copy
  has no `training` database until production does, and it is DML-only, so Flyway cannot create the schema there.
- The gateway and user-profile-service both need `TRAINING_SERVICE_URL`.
- health-service is missing from `k8s/base` and `docker-compose.deploy.yml` today, and so is the gateway's
  `HEALTH_SERVICE_URL`. v5 Health cannot work in those stacks without it. Add it together with training-service.
- CI: add a `training-service` maven entry to the matrix.

### Generated data

`scripts/seed-health-demo.mjs` is the generated-data path. It sends dev-only data through the real sync API under the
origin `com.nutritrack.demo`. For v5 it needs at least **8 nights**, and overnight **and** daytime readings of HRV, SpO2,
respiratory rate and temperature at most 30 minutes apart, plus `MOVEMENT` for each night. Fewer than three baseline days
leaves stress in `CALIBRATING`, and a single morning HRV reading per day is not enough. Keep one deliberate gap so the empty
states stay visible.

## 6. Unavailable data

The server reports what is missing. The client decides what to tell the user.

| Situation | UI |
|---|---|
| Health Connect absent, outdated or permission denied | Existing `accessState` / `degradedCopy` wording |
| Permission granted, no reading for this night or day | "No reading", with the type's last sync time from `GET /sync/status` |
| Reading exists but is old | Show it with its own date and time. Never relabel it as today |
| Request failed | Error with retry. A failed read is never shown as "no data" |
| Stress not `OK` | No number, no band, no bars. Text by reason |
| Average exists, series does not | Show the average and disable the overlay with a short explanation |

Production code must not import the fixture or the seed data.

## 7. Deviations and known gaps

| Item | v5 handoff | This implementation |
|---|---|---|
| Stress | Bind to a source score, never derive one | Derived from HRV and heart rate (D9). Label it "Estimated from heart rate variability and heart rate", not "Your wearable estimates" |
| HRV | Shown | The current ring does not export HRV to Health Connect, so HRV **and stress** are unavailable for real users until a source does |
| Movement | Toggle with bars | Health Connect has no movement type. Only generated data can fill it. Real users see it as unavailable |
| Temperature | Absolute °C | Only `BODY_TEMPERATURE` (absolute). Skin-temperature deltas are not read and must not be shown as absolute |
| Total energy | 1,586 kcal | No source: total calories is not among the synced types, and adding it needs a new permission and Play declaration. Show "Not available". Do not compute it from active energy |
| Active-energy goal | 600 kcal | No stored goal exists. Show the value without a goal |
| Baseline | n/a | Walking raises heart rate and is not removed from stress unless Health Connect recorded an exercise session |
| Workout start | n/a | Starting a workout needs a connection. Everything after that works offline until it syncs |
| Past weeks | n/a | Planned sets for a past week use the plan as it is now. Plan history is not kept |

## 8. Review checklist (T10)

- No fixture value, sample reading or default score reachable in a production build.
- No migration added to health-service or user-profile-service. Existing response fields unchanged.
- Stage intervals tile the window. Stage lookup is end-exclusive. x comes from time, not index.
- Every query in training-service filters by the JWT subject, including child ids sent by the client.
- Repeating each write gives one row and the same answer. Finish runs once.
- Planned and completed sets are separate fields in the API and separate labels in the UI.
- Account deletion reaches training-service, and a failure there keeps the step open.
