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
