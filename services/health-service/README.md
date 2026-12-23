# health-service

Health Connect data container — ingests activity, sleep, and vitals from the Android client,
deduplicates by `(user_id, hc_record_id)`, computes daily rollups, and serves chart/read APIs.

## Container

- Build: multi-stage `Dockerfile` (Maven build -> JRE 21 runtime). Standalone
  Maven project (Railway root directory = `/services/health-service`).
- Port: `8080` (private network only; local default `8087`).
- Database: PostgreSQL `health` (Flyway migrations in this folder).

## Local PostgreSQL setup

`infra/postgres/init/01-create-databases.sql` creates the `health` database only on an
empty `pgdata` volume. If you already have a local `pgdata` volume, either run
`createdb -U nutritrack health` inside the Postgres container or drop the volume before
starting the stack.

## Key environment variables

| Variable | Purpose |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://.../health` (not `DATABASE_URL`) |
| `SPRING_DATASOURCE_USERNAME` / `PASSWORD` | Postgres credentials |
| `JWKS_URI` | auth-service JWKS endpoint for JWT validation |
| `PORT` | `8080` on Railway (`8087` local default) |

## Retention and maintenance

- **Heart-rate retention.** `RetentionJob` runs nightly (03:30) and deletes heart-rate samples and
  HEART_RATE envelopes older than 90 days, under a Postgres advisory lock so only one node purges.
  Deletes run in chunks of 10,000, and each chunk autocommits. An interruption can leave a
  partly purged dataset. A rerun finishes the job, because the deletes are idempotent. No
  day-level or whole-run transaction is promised.
- **Index build.** `V3` creates `idx_hc_record_hr_end_time` with `CREATE INDEX CONCURRENTLY`, so
  reads and writes on `hc_record` continue during the build. It runs outside a transaction
  (`V3__hr_retention_index.sql.conf`), and Flyway uses a session-level lock (`FlywayConfig`).
  The earlier hang was Flyway's default transaction-level lock: it kept a transaction open on the
  migration connection, and `CONCURRENTLY` waited on that transaction's snapshot forever. If a
  build fails, it leaves an INVALID index: run `DROP INDEX CONCURRENTLY idx_hc_record_hr_end_time`
  and restart the service.
- **Schema.** `V2` creates `hc_device_daily_total`; `V4` adds `captured_at`, backfilled from
  `updated_at`, then sets it NOT NULL. A database that already has `V2` runs only `V4`.
- **Daily totals.** `POST /api/health/sync/{type}` with `dailyTotals` requires a batch-level
  `totalsReadAt` (an ISO instant, the device's read time). A stored total is replaced by a batch
  with an equal or newer `totalsReadAt`; an equal time is a tie and the incoming value is stored.
  Idempotency is value-level, not zero-write: a replay of the same batch leaves the stored value and
  `captured_at` unchanged, while `updated_at` may move. The server accepts `totalsReadAt` up to
  exactly 24h (PT24H, the max future skew) ahead of its clock; 24h plus 1ms is rejected with 400.
  Dates where the server already holds a total read at a later device time are listed in
  `supersededDailyTotals`. That is a normal result of out-of-order delivery, not an error.
- Daily totals are ordered by the device's own read time (clamped to server time), which the
  server trusts only to order one device's readings: a clock running fast cannot pin a value, and a
  clock set backward delays corrections by the size of the jump, after which the next sync's
  re-read takes over.

## Resync sweep (`staleIds`)

A resync batch may carry `staleIds`: records this app uploaded earlier, each with the `lastModified` it sent.
A claim removes its row only when the stored `lastModified` still equals the claimed one, and only for the
user who sent it, so a row another device has since rewritten survives. A resync removes only records this app
uploaded earlier that Health Connect no longer reports, never a blind range. The client sends the sweep last,
after every page is accepted and before it commits, so a partial resync removes nothing. Claims that do not fit in
one sweep batch are queued on the device and sent on later syncs; a queued claim leaves the queue when the server accepts
it, when the record is uploaded or deleted again, or when erase clears the queue. Nothing is dropped by age, size or
restart. v1 targets one device per user; a second device is not supported.

## Contract: names, units, stage codes, and `totalsReadAt`

### Record types and read metrics

The sync endpoint takes record types (`POST /api/health/sync/{RECORD_TYPE}`). The read endpoints take metric
names in the `metrics` parameter of `GET /api/health/daily`. The two sets differ. This table is the mapping.

| Record type (sync path) | Metric name (read API) | Unit | Notes |
|---|---|---|---|
| `STEPS` | `STEPS` | steps | Daily total: the device total when one is sent, else the sum of records |
| `DISTANCE` | `DISTANCE_M` | metres | |
| `ACTIVE_CALORIES` | `ACTIVE_KCAL` | kcal | |
| `EXERCISE_SESSION` | `EXERCISE_MIN` | minutes | Sessions are also listed by `GET /api/health/exercise` |
| `SLEEP_SESSION` | `SLEEP_MIN` | minutes | Session duration, start to end, awake time included (the four stage metrics add up to it) |
| `SLEEP_SESSION` (stages) | `SLEEP_DEEP_MIN`, `SLEEP_REM_MIN`, `SLEEP_LIGHT_MIN`, `SLEEP_AWAKE_MIN` | minutes | From the stage codes below |
| `HEART_RATE` | `HR` | bpm | Samples; intraday buckets from `GET /api/health/heart-rate/intraday` |
| `RESTING_HEART_RATE` | `RESTING_HR` | bpm | Also `GET /api/health/vitals?type=RESTING_HEART_RATE` |
| `HRV_RMSSD` | `HRV_RMSSD` | ms | |
| `OXYGEN_SATURATION` | `SPO2` | % | |
| `RESPIRATORY_RATE` | `RESP_RATE` | breaths/min | |
| `BODY_TEMPERATURE` | `BODY_TEMP` | °C | |
| `BLOOD_PRESSURE` | `BP_SYSTOLIC`, `BP_DIASTOLIC` | mmHg | Sent as `value` (systolic) and `value2` (diastolic) |
| `MOVEMENT` | _(none)_ | source unit | Interval record (`end > start`, `value >= 0`). No `HealthMetric`, no daily rollup, no samples/stages/dailyTotals. Used by `GET /api/health/sleep/nights/{wakeDate}` only; not synced from Health Connect / Android plugin. |

A day with no data is `null` for that metric, never `0`. A 0 is a real zero.

### Sleep stage codes

| Code | Meaning | Counted in the stage totals |
|---|---|---|
| 0 | unknown | no |
| 1 | awake | yes (`SLEEP_AWAKE_MIN`) |
| 2 | sleeping, unspecified | no (stored) |
| 3 | out of bed | no (stored) |
| 4 | light | yes (`SLEEP_LIGHT_MIN`) |
| 5 | deep | yes (`SLEEP_DEEP_MIN`) |
| 6 | REM | yes (`SLEEP_REM_MIN`) |

These codes are also in the OpenAPI description of `GET /api/health/sleep/{id}/stages` and of the `stage` field.

### `totalsReadAt`

`totalsReadAt` is a batch-level field. It is **required whenever `dailyTotals` is not empty**. Send the time the
device read its daily totals as an ISO-8601 UTC instant, for example `"2026-12-18T19:02:00Z"`. It may be up to
24 hours ahead of the server clock. The server stores it as the time the totals were read, and a newer
`totalsReadAt` replaces an older total for the same date. The validation error names the field, the condition and
the format.

## v5 Health & Sleep extensions

See [health-service v5 extensions](../../docs/design/health-service-v5-extensions.md) for the full contract,
payload shapes, and stress derivation rule. No Flyway migration is added (schema stays at V5); existing
endpoints, response fields, and rollups are unchanged.

| Endpoint | Purpose |
|---|---|
| `GET /api/health/sleep/nights?from=&to=` | Resolved main sleep night per wake date (at most 92 days). Highest-duration origin, 60-minute fragment join, naps excluded, stages tiled over `[start, end)`. |
| `GET /api/health/sleep/nights/{wakeDate}` | Full sleep night detail: tiled stages, all 5 overnight vital series (exact stats before 30 s thinning), and clipped `MOVEMENT` points (or `null`). |
| `GET /api/health/vitals/overview?date=&zone=&days=7` | Latest reading (before end of `date`, however old), morning reading (last in `[night.end or 04:00, 12:00)` local), and overnight sleep stats for the 5 v5 vitals over 1–31 days, plus `restingHeartRate`. |
| `GET /api/health/stress?date=&zone=` | Derived stress score (`hrv-hr-v1`, bands Low 0–33 / Moderate 34–66 / High 67–100) for `awake` and `duringSleep`. Requires `HRV_RMSSD`, `HEART_RATE`, and ≥ 3 baseline days from the prior 14 days; otherwise returns an explicit non-`OK` status with `null` scores. |
| `GET /api/health/activity/window?from=&to=` | Heart-rate summary (`from <= t < to`), prorated highest-origin `activeKcal`, and overlapping `EXERCISE_SESSION` rows for an instant window up to 24 hours. |

The `MOVEMENT` record type is accepted by `POST /api/health/sync/MOVEMENT` for generated/synthetic overnight
movement series only (not added to the Android Health Connect plugin or `HC_TYPES`).
