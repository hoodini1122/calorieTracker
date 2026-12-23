# Railway deploy — full stack

One Railway **project**, one Railway **service per deployable folder**. Every
folder below has its own `Dockerfile` and is built from that root directory.

## All Railway services

| Railway service | Root directory | Watch paths | Public? | Notes |
|---|---|---|---|---|
| `postgres` | `/infra/postgres` | `/infra/postgres/**` | No | Persistent volume required |
| `redis` | `/infra/redis` | `/infra/redis/**` | No | Catalog cache |
| `gateway` | `/services/gateway` | `/services/gateway/**` | **Yes** | API + Swagger |
| `frontend` | `/frontend` | `/frontend/**` | **Yes** | React SPA |
| `auth-service` | `/services/auth-service` | `/services/auth-service/**` | No | |
| `user-profile-service` | `/services/user-profile-service` | `/services/user-profile-service/**` | No | DB: `users` |
| `food-catalog-service` | `/services/food-catalog-service` | `/services/food-catalog-service/**` | No | DB: `food_catalog` + Redis |
| `diary-service` | `/services/diary-service` | `/services/diary-service/**` | No | DB: `diary` |
| `health-service` | `/services/health-service` | `/services/health-service/**` | No | DB: `health` — Health Connect sync, sleep, vitals, stress. See "health-service" below |
| `training-service` | `/services/training-service` | `/services/training-service/**` | No | DB: `training` — exercise catalogue, plans, sessions. See "training-service" below |
| `nutrient-enrichment-service` | `/services/nutrient-enrichment-service` | `/services/nutrient-enrichment-service/**` | No | DB: `enrichment` — see `docs/railway-enrichment.md` |
| `nevo-service` | `/services/nevo-service` | `/services/nevo-service/**` | No | DB: `nevo` — see `docs/railway-nevo.md` |
| `libretranslate` | `/services/libretranslate` | `/services/libretranslate/**` | No | NL→EN for NEVO — see `docs/railway-libretranslate.md` |

`recommendation-service` is Phase 6 — no Dockerfile until implemented.

Private networking: `http://<service-name>.railway.internal:<port>` (plain HTTP).

## Infrastructure

### postgres

See `infra/postgres/README.md`.

- Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB=postgres`.
- Attach a **volume** on `/var/lib/postgresql/data`.
- Init script creates `users`, `food_catalog`, `diary`, `enrichment`, `nevo`, `health`, `training` on first boot
  (local Compose, `infra/postgres/init/01-create-databases.sql`). On Railway, create the
  `health` and `training` databases manually if the plugin does not (the init script only runs
  on an empty data volume).
- Create `health` and `training` once with `psql` (or the Railway database shell):
  `CREATE DATABASE health;` and `CREATE DATABASE training;` as the `POSTGRES_USER` role.
  Flyway creates the schema on first start of each service; the role must own the database.

### redis

See `infra/redis/README.md`.

- No secrets required for the default config.
- `food-catalog-service` uses `REDIS_HOST=redis.railway.internal`, `REDIS_PORT=6379`.

## Application variables

### Shared

| Variable | Services |
|---|---|
| `INTERNAL_API_KEY` | `auth-service`, `user-profile-service` (same value) |
| `AUTH_MODE` | `auth-service`; frontend build arg `VITE_AUTH_MODE` |
| `PORT` | All backends: `8080` |

### auth-service

| Variable | Value |
|---|---|
| `USER_SERVICE_URL` | `http://user-profile-service.railway.internal:8080` (**required on Railway** — unset defaults to `localhost:8082` and login fails with 403/503) |
| `INTERNAL_API_KEY` | same value as on `user-profile-service` |
| `AUTH_MODE` | `prod` for live Google login |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (when `AUTH_MODE=prod`) |
| `JWT_PRIVATE_KEY_PEM` | RS256 private key PEM |

### user-profile-service

| Variable | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres.railway.internal:5432/users` |
| `SPRING_DATASOURCE_USERNAME` | same as `POSTGRES_USER` |
| `SPRING_DATASOURCE_PASSWORD` | same as `POSTGRES_PASSWORD` |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` |
| `INTERNAL_API_KEY` | shared secret |
| `HEALTH_SERVICE_URL` | `http://health-service.railway.internal:8080` (used by account deletion) |
| `TRAINING_SERVICE_URL` | `http://training-service.railway.internal:8080` (used by account deletion; sends `X-Internal-Api-Key`) |

### health-service

| Variable | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres.railway.internal:5432/health` |
| `SPRING_DATASOURCE_USERNAME` | same as `POSTGRES_USER` |
| `SPRING_DATASOURCE_PASSWORD` | same as `POSTGRES_PASSWORD` |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` (**required**) |
| `INTERNAL_API_KEY` | shared secret with `user-profile-service` (**required** — the service refuses to start when it is empty) |
| `PORT` | `8080` |

Flyway migrations V1–V5 run on first start. The v5 extension endpoints (`/api/health/sleep/*`,
`/vitals/overview`, `/stress`, `/activity/window`) add no migration. Ingestion of the
`MOVEMENT` sync type needs no extra variable. Design: `docs/design/health-service-v5-extensions.md`.

Gateway and user-profile reach it at `http://health-service.railway.internal:8080`.

### training-service

| Variable | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres.railway.internal:5432/training` |
| `SPRING_DATASOURCE_USERNAME` | same as `POSTGRES_USER` |
| `SPRING_DATASOURCE_PASSWORD` | same as `POSTGRES_PASSWORD` |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` (**required**) |
| `INTERNAL_API_KEY` | shared secret with `user-profile-service` (**required** — fails closed when empty) |
| `PORT` | `8080` |

Flyway creates the schema (V1) and seeds the 37-exercise catalogue (V2) on first start.
Contract: `docs/design/training-service-contract.md`. It listens on `/api/training/**`, which
the gateway routes to it. The internal account-deletion endpoint is
`DELETE /internal/users/{userId}/data`; it is not routed through the gateway.

### food-catalog-service

| Variable | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres.railway.internal:5432/food_catalog` |
| `SPRING_DATASOURCE_USERNAME` / `PASSWORD` | postgres credentials |
| `REDIS_HOST` | `redis.railway.internal` |
| `REDIS_PORT` | `6379` |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` |
| `OFF_BASE_URL` | `https://world.openfoodfacts.org` |
| `OFF_USER_AGENT` | `NutriTrack - Server - Version 0.1` |
| `FOOD_REDIS_ENABLED` | `true` |
| `ENRICHMENT_ENABLED` / `ENRICHMENT_SERVICE_URL` | see `docs/railway-enrichment.md` |
| `NEVO_ESTIMATE_ENABLED` / `NEVO_SERVICE_URL` | see `docs/railway-nevo.md` |
| `INTERNAL_API_KEY` | shared with enrichment + nevo services |

### diary-service

| Variable | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres.railway.internal:5432/diary` |
| `SPRING_DATASOURCE_USERNAME` / `PASSWORD` | postgres credentials |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` |
| `FOOD_SERVICE_URL` | `http://food-catalog-service.railway.internal:8080` |
| `USER_SERVICE_URL` | `http://user-profile-service.railway.internal:8080` |

### gateway

| Variable | Value |
|---|---|
| `AUTH_SERVICE_URL` | `http://auth-service.railway.internal:8080` |
| `USER_SERVICE_URL` | `http://user-profile-service.railway.internal:8080` |
| `FOOD_SERVICE_URL` | `http://food-catalog-service.railway.internal:8080` |
| `DIARY_SERVICE_URL` | `http://diary-service.railway.internal:8080` (**required** — must include `http://`; bare `host:port` breaks routing) |
| `HEALTH_SERVICE_URL` | `http://health-service.railway.internal:8080` (**required** — the startup validator checks it on Railway) |
| `TRAINING_SERVICE_URL` | `http://training-service.railway.internal:8080` (**required** — same validator; `/api/training/**` routes here) |
| `JWKS_URI` | `http://auth-service.railway.internal:8080/.well-known/jwks.json` (**required** — empty/broken host → authenticated `/api/**` 500 `Host is not specified`) |
| `CORS_ALLOWED_ORIGINS` | `https://<frontend-domain>` |
| `SWAGGER_UI_ENABLED` | `true` |

### frontend

Runtime (optional — Railway injects `PORT` automatically; nginx uses it):

| Variable | Value |
|---|---|
| `GATEWAY_UPSTREAM` | `gateway.railway.internal:8080` only if using nginx `/api` proxy (usually leave unset and use `VITE_API_BASE_URL` instead) |

Build args:

| Build arg | Value |
|---|---|
| `VITE_API_BASE_URL` | `https://<gateway-domain>` (include `https://`; host-only values are auto-fixed at build time) |
| `VITE_GOOGLE_CLIENT_ID` | Google web client id |
| `VITE_AUTH_MODE` | `dev` or `prod` |

Google OAuth (`redirect_uri_mismatch` fix): `docs/google-oauth-setup.md` —
register `https://<frontend-domain>/auth/callback` on the Web client.

## Deploy order

1. `postgres` (+ volume) and `redis`
2. `health-service` → `training-service` → `user-profile-service` → `auth-service` → `food-catalog-service` → `diary-service`
3. `gateway`
4. `frontend`

Before step 2, create the `health` and `training` databases (see the postgres section).
`health-service` and `training-service` must be running before the gateway starts, because
the gateway validates their URLs on Railway. On an upgrade, deploy `training-service` before the
new `user-profile-service`: account deletion calls training-service, and a missing service means
retries (see `docs/design/v5-architecture.md` section 5).

## Out-of-band items (not in this repo)

These must be done by hand on the cluster or the Railway project. They are not in any file here.

- **Kubernetes (`k8s/base/postgres.yaml`):** the Postgres pod mounts a ConfigMap named
  `postgres-init-scripts` at `/docker-entrypoint-initdb.d`. That ConfigMap is created outside
  the repo. Add `CREATE DATABASE health;` and `CREATE DATABASE training;` to it. The init
  scripts only run on an empty data volume, so existing clusters also need the next item.
- **Existing volumes (local Compose and any Postgres with data):** the init SQL does not re-run
  when the `pgdata` volume already exists. Create the new databases by hand:
  ```bash
  docker compose exec postgres psql -U nutritrack -d postgres -c "CREATE DATABASE health;"
  docker compose exec postgres psql -U nutritrack -d postgres -c "CREATE DATABASE training;"
  ```
  or `createdb -U nutritrack training`. Skip any that already exist.
- **ACC copy (local Compose only):** `health-service` in `docker-compose.yml` reads the LAN ACC
  database (`ACC_DB_*`), which is DML-only, so Flyway cannot run there. `training-service` uses
  the local `postgres` container instead, because the ACC copy has no `training` database.
  The Railway services above use the Railway Postgres plugin, not ACC.

## Phase-specific notes

- Phase 1: `docs/railway-phase1.md`
- Phase 2 food catalog: `docs/railway-phase2.md`
- Phase 3 diary: `docs/railway-phase3.md`

## Local equivalent

```bash
cp .env.example .env
docker compose --profile full up --build
```
