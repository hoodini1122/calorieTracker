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
