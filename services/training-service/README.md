# training-service

NutriTrack training data service — serves the exercise catalogue, workout plans, workout sessions
and set logging, exercise history with personal bests, weekly summaries, and weekly muscle coverage.

Contract and architecture: see [training-service-contract.md](../../docs/design/training-service-contract.md)
and [v5-architecture.md](../../docs/design/v5-architecture.md).

## Container

- Build: multi-stage `Dockerfile` (Maven build -> JRE 21 runtime). Standalone Maven project
  (Railway root directory = `/services/training-service`).
- Port: `8080` (private network only; local default `8089`).
- Database: PostgreSQL `training` (Flyway migrations `V1__training_schema.sql` and
  `V2__seed_exercises.sql` in this folder).
- Gateway path: `/api/training/**` (Swagger docs at `/api-docs/training/**`).

## Local PostgreSQL setup

`infra/postgres/init/01-create-databases.sql` creates the `training` database only on an empty
`pgdata` volume. If you already have a local `pgdata` volume, either run
`createdb -U nutritrack training` inside the Postgres container or drop the volume before starting
the stack.

In `docker-compose.yml`, `training-service` uses the local `postgres` container (not the ACC
database variables).

## Key environment variables

| Variable | Purpose |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://.../training` (default `jdbc:postgresql://localhost:5432/training`) |
| `SPRING_DATASOURCE_USERNAME` / `PASSWORD` | Postgres credentials |
| `JWKS_URI` | auth-service JWKS endpoint for JWT validation |
| `INTERNAL_API_KEY` | Shared secret guarding `DELETE /internal/users/{userId}/data` (required on Railway; must not be `dev-internal-key`) |
| `PORT` | `8080` on Railway (`8089` local default) |

## API overview

All `/api/training/**` endpoints require a valid JWT; data is scoped strictly to the JWT subject.
Cross-user reads return `404`; conflicting client IDs return `409 ID_CONFLICT`.

- `GET /api/training/exercises`, `GET /api/training/exercises/{id}`, `GET /api/training/exercises/{id}/history`
- `GET /api/training/plans`, `GET /api/training/plans/{id}`, `POST /api/training/plans`, `PUT /api/training/plans/{id}`, `POST /api/training/plans/{id}/activate`, `DELETE /api/training/plans/{id}`
- `POST /api/training/sessions`, `GET /api/training/sessions/active`, `GET /api/training/sessions`, `GET /api/training/sessions/{id}`, `PUT /api/training/sessions/{id}`, `POST /api/training/sessions/{id}/finish`, `DELETE /api/training/sessions/{id}`
- `GET /api/training/weeks`, `GET /api/training/coverage`
- Internal (not routed by gateway): `DELETE /internal/users/{userId}/data` with `X-Internal-Api-Key`
