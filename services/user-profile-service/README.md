# user-profile-service

User profile container — profile, body-weight log, goals engine. See
`docs/calorie-tracker-architecture.md` §5.5.

- Owns the user record (Google sub, email, role) and physical profile (sex,
  height, age, activity level, objective).
- Body-weight tracking (append-only log with optional delete of own entries, FR-10).
- Goals engine (FR-12): computes suggested nutrient/water targets from sex,
  weight, height, age, and activity (Mifflin-St Jeor, DRV reference intakes,
  ~35 ml/kg water); preserves user overrides.
- Onboarding: `POST /api/users/me/onboarding` saves height/weight/diet goal
  (plus sex, birth date, activity) and applies computed nutrient goals.
- Weight API: `POST/GET /api/users/me/weight`, `DELETE /api/users/me/weight/{id}`.
- Feedback API: `POST/GET /api/users/me/feedback` (user submissions with
  Pending/Accepted/Completed status); moderators/admins update status via
  `PATCH /api/users/feedback/{id}/status`.

## Container

- Build: multi-stage `Dockerfile` (Maven build → JRE 21 runtime). Standalone
  Maven project (Railway root directory = `/services/user-profile-service`).
- Port: `8080` (private network only).
- Database: PostgreSQL `users` (Flyway migrations in this folder).

## Account deletion

What deletion does on the server, in order. The same description is in the privacy policy (section "Deleting your
account") and in the device check doc; if you change one, change all three.

- **Request.** `DELETE /api/users/me` with `{"confirm":"DELETE"}`. Anything else is 400 and writes nothing. A valid
  request locks the account (`app_user.deletion_requested_at`) and records a job (`account_deletion`) in one
  transaction, then returns 202. A repeat returns the same body. The first step, revoking refresh tokens, is
  attempted right after that commit.
- **Lock.** While locked, every other `/api/**` method on the profile is 403 `ACCOUNT_DELETION_PENDING`; the internal
  upsert used by sign-in is 409 with the same code, so no token is issued. `GET /api/users/internal/accounts/{id}/state`
  (shared key) reports `ACTIVE` or `PENDING` for auth's refresh check.
- **Worker.** Runs every minute under a Postgres session advisory lock (only one worker does the work). It calls
  auth (revoke tokens), diary, health (followed by training-service) and food with `X-Internal-Api-Key`, in that order,
  and records each step's success (the `HEALTH` step completes only when both health-service and training-service return
  2xx). A failed step is retried with backoff: 1 minute, doubling, capped at 1 hour. A blank key fails the job without
  any call.
- **Sweep.** Once the access-token TTL plus a grace period has passed (`sweep_after`, default 20 minutes after the
  request), all five services are called again, because a token issued before the lock can still write to them during
  the first TTL. Then one transaction deletes the account's update acknowledgements, feedback, goals, weight log and the
  profile itself. The job row stays with only the user id, timestamps, counters and the last error.
- **Not enforced here.** The privacy policy's bound on backups (30 days) is text only; nothing in this service
  enforces it.
- **On the device** (not this service): the app resets its own state, revokes its Health Connect permissions (which
  Health Connect applies fully only after the app restarts), and offers clearing the app's data as the fallback if
  anything remains. The server cannot do these.

## Key environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL `users` database |
| `JWKS_URI` | auth-service JWKS endpoint for JWT validation |
| `FOOD_SERVICE_URL` | food-catalog-service (nutrient reference-intake data), and the account-deletion sweep |
| `AUTH_SERVICE_URL`, `DIARY_SERVICE_URL`, `HEALTH_SERVICE_URL`, `TRAINING_SERVICE_URL` | downstream base URLs for the account-deletion worker |
| `INTERNAL_API_KEY` | shared key for internal endpoints; blank fails closed |
| `ACCESS_TOKEN_TTL` | must match auth's; sets the sweep time |
| `ACCOUNT_DELETION_WORKER_ENABLED`, `ACCOUNT_DELETION_SWEEP_GRACE`, `ACCOUNT_DELETION_INITIAL_BACKOFF`, `ACCOUNT_DELETION_MAX_BACKOFF`, `ACCOUNT_DELETION_ALERT_AFTER` | worker timing; the alert logs at ERROR for a job pending longer than the value |
