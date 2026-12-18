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
- **Index build.** `V3` creates `idx_hc_record_hr_end_time` with a plain `CREATE INDEX`, which is
  safe because M3 has never been deployed. On a populated `hc_record`, build it out of band with
  `CREATE INDEX CONCURRENTLY` during a maintenance window. Flyway's non-transactional run of
  `CONCURRENTLY` hung in the test container, so it is not used in the startup path. If a build
  fails, it leaves an INVALID index: run `DROP INDEX CONCURRENTLY idx_hc_record_hr_end_time`,
  then rebuild.
- **Daily totals.** `POST /api/health/sync/{type}` with `dailyTotals` requires a batch-level
  `totalsReadAt` (an ISO instant, the device's read time). A stored total is replaced only by a
  batch with an equal or newer `totalsReadAt`. The response lists stale dates in
  `staleDailyTotals`.
