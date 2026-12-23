# training-service contract

Status: accepted, 2026-12-22. Read [v5 architecture](v5-architecture.md) first.

## 1. Service

- `services/training-service`, package `com.nutritrack.training`, Java 21, Spring Boot 4.1.0. Copy health-service's setup: `JdbcClient`,
  Flyway, resource-server security, springdoc, `RequestLoggingFilter`, internal key check and startup validator, Testcontainers.
- Database `training`. Port `${PORT:8089}`. Variables: `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`,
  `SPRING_DATASOURCE_PASSWORD`, `JWKS_URI`, `INTERNAL_API_KEY`.
- Public paths are under `/api/training` and need a JWT. The user is always the JWT subject.
- Errors: `{"error": "text", "code": "CODE"}`. `code` is present when this document names one.
- Another user's plan or session reads as **404**. A client id that belongs to another user is **409** `ID_CONFLICT`.
- Weights are kilograms with at most 2 decimals. Dates are ISO dates. Weeks run **Monday to Sunday**.
- The server never decides what "today" is. The client sends dates.

## 2. Muscles, equipment, load

### Muscle groups and map keys

Map keys are the `data-muscle` values in the v5 body maps. Never use `base`. Update every path that carries a key, front and back.

| Group | Label | Map keys |
|---|---|---|
| `CHEST` | Chest | `chest` |
| `BACK` | Back | `upper`, `lower`, `lats`, `traps` |
| `SHOULDERS` | Shoulders | `shoulder` |
| `BICEPS` | Biceps | `bicep` |
| `TRICEPS` | Triceps | `tricep` |
| `CORE` | Core | `abs`, `oblique` |
| `QUADS` | Quads | `quad` |
| `GLUTES` | Glutes | `glute` |
| `HAMSTRINGS` | Hamstrings | `ham` |
| `CALVES` | Calves | `calves` |
| `FOREARMS` | Forearms | `arm` |
| `ADDUCTORS` | Inner thighs | `inner` |

The first ten are the filter chips, in the mockup's order: Chest, Back, Shoulders, Biceps, Triceps, Core, Quads, Glutes, Hamstrings,
Calves. The last two appear as secondary muscles and in coverage only when they have sets.

An exercise has exactly **one primary group**. Its primary map keys all belong to that group. Secondary muscles are a list of
`{group, label, mapKeys}`, so "Upper traps" can highlight only `traps`.

### Equipment

`BARBELL`, `DUMBBELLS`, `CABLE`, `MACHINE`, `BODYWEIGHT`, `KETTLEBELL`, `BAND`.

### Load mode and volume

| `loadMode` | `kg` means | Volume of a set |
|---|---|---|
| `TOTAL` | The whole load: bar with plates, or the stack | `kg x reps` |
| `PER_HAND` | One dumbbell | `2 x kg x reps` |
| `BODYWEIGHT` | Added weight, 0 if none | `kg x reps` |

Body mass is never counted. The UI shows "per hand" next to the field for `PER_HAND`. The session keeps a copy of the mode, so a later
catalogue change cannot alter old volume.

Fixture: 1440 + 1080 + 840 + 432 + 720 = **4512 kg**.

## 3. Schema

`V1__training_schema.sql`. This is a new database, so numbering starts at V1.

```sql
CREATE TABLE exercise (
    id              VARCHAR(64)  PRIMARY KEY,          -- slug, stable forever
    name            VARCHAR(120) NOT NULL,
    equipment       VARCHAR(16)  NOT NULL,
    load_mode       VARCHAR(16)  NOT NULL,
    primary_group   VARCHAR(16)  NOT NULL,
    primary_keys    TEXT[]       NOT NULL,
    default_sets    SMALLINT     NOT NULL,
    default_reps    SMALLINT     NOT NULL,
    default_rest_sec SMALLINT    NOT NULL,
    active          BOOLEAN      NOT NULL DEFAULT TRUE  -- never delete a row, history refers to it
);

CREATE TABLE exercise_secondary_muscle (
    exercise_id  VARCHAR(64) NOT NULL REFERENCES exercise(id),
    position     SMALLINT    NOT NULL,
    muscle_group VARCHAR(16) NOT NULL,
    label        VARCHAR(40) NOT NULL,
    map_keys     TEXT[]      NOT NULL,
    PRIMARY KEY (exercise_id, position)
);

CREATE TABLE training_plan (
    id              UUID PRIMARY KEY,                  -- from the client
    user_id         UUID         NOT NULL,
    name            VARCHAR(80)  NOT NULL,
    start_date      DATE         NOT NULL,
    duration_weeks  SMALLINT     NOT NULL CHECK (duration_weeks BETWEEN 1 AND 52),
    active          BOOLEAN      NOT NULL DEFAULT FALSE,
    version         INTEGER      NOT NULL,
    last_save_id    UUID         NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL,
    updated_at      TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_plan_user ON training_plan (user_id, created_at DESC);
CREATE UNIQUE INDEX uq_plan_one_active ON training_plan (user_id) WHERE active;

CREATE TABLE plan_workout (
    id           UUID PRIMARY KEY,
    plan_id      UUID        NOT NULL REFERENCES training_plan(id) ON DELETE CASCADE,
    day_of_week  SMALLINT    NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),   -- 1 = Monday
    name         VARCHAR(80) NOT NULL,
    CONSTRAINT uq_plan_day UNIQUE (plan_id, day_of_week) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE plan_exercise (
    id              UUID PRIMARY KEY,
    plan_workout_id UUID         NOT NULL REFERENCES plan_workout(id) ON DELETE CASCADE,
    exercise_id     VARCHAR(64)  NOT NULL REFERENCES exercise(id),
    position        SMALLINT     NOT NULL,
    sets            SMALLINT     NOT NULL CHECK (sets BETWEEN 1 AND 20),
    reps            SMALLINT     NOT NULL CHECK (reps BETWEEN 1 AND 100),
    rest_sec        SMALLINT     NOT NULL CHECK (rest_sec BETWEEN 0 AND 900),
    target_kg       NUMERIC(6,2) NULL CHECK (target_kg >= 0),
    CONSTRAINT uq_plan_exercise_pos UNIQUE (plan_workout_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE workout_session (
    id               UUID PRIMARY KEY,                 -- from the client
    user_id          UUID         NOT NULL,
    status           VARCHAR(16)  NOT NULL,            -- IN_PROGRESS, FINISHED, DISCARDED
    plan_id          UUID         NULL,                -- no foreign key: history outlives the plan
    plan_workout_id  UUID         NULL,
    plan_name        VARCHAR(80)  NULL,
    name             VARCHAR(80)  NOT NULL,
    local_date       DATE         NOT NULL,            -- date at the start, in the user's zone
    started_at       TIMESTAMPTZ  NOT NULL,
    finished_at      TIMESTAMPTZ  NULL,
    revision         INTEGER      NOT NULL,
    updated_at       TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_session_user_date ON workout_session (user_id, local_date DESC, started_at DESC);
CREATE UNIQUE INDEX uq_session_one_active ON workout_session (user_id) WHERE status = 'IN_PROGRESS';

CREATE TABLE session_exercise (
    id             UUID PRIMARY KEY,
    session_id     UUID        NOT NULL REFERENCES workout_session(id) ON DELETE CASCADE,
    exercise_id    VARCHAR(64) NOT NULL REFERENCES exercise(id),
    position       SMALLINT    NOT NULL,
    load_mode      VARCHAR(16) NOT NULL,               -- copy
    primary_group  VARCHAR(16) NOT NULL,               -- copy
    planned_sets   SMALLINT    NOT NULL,               -- 0 when added during the workout
    planned_reps   SMALLINT    NULL,
    rest_sec       SMALLINT    NOT NULL
);
CREATE INDEX idx_session_exercise ON session_exercise (session_id, position);
CREATE INDEX idx_session_exercise_history ON session_exercise (exercise_id, session_id);

CREATE TABLE session_set (
    id                  UUID PRIMARY KEY,
    session_exercise_id UUID         NOT NULL REFERENCES session_exercise(id) ON DELETE CASCADE,
    position            SMALLINT     NOT NULL,
    kg                  NUMERIC(6,2) NULL CHECK (kg >= 0),
    reps                SMALLINT     NULL CHECK (reps BETWEEN 0 AND 999),
    completed_at        TIMESTAMPTZ  NULL,             -- null = not completed
    CONSTRAINT ck_completed CHECK (completed_at IS NULL OR (kg IS NOT NULL AND reps >= 1))
);
CREATE INDEX idx_session_set ON session_set (session_exercise_id, position);
```

`V2__seed_exercises.sql` seeds the catalogue. The first nine ids match the supplied artwork. The client maps id to image and shows a
neutral icon for the rest; the API has no image field.

Default sets are 3. "Rest" is seconds.

| id | Name | Equipment | Load | Primary (keys) | Secondary | Reps | Rest |
|---|---|---|---|---|---|---|---|
| `bench-press` | Bench press | BARBELL | TOTAL | CHEST (chest) | Shoulders, Triceps | 8 | 90 |
| `incline-dumbbell-press` | Incline dumbbell press | DUMBBELLS | PER_HAND | CHEST (chest) | Shoulders, Triceps | 10 | 90 |
| `shoulder-press` | Shoulder press | DUMBBELLS | PER_HAND | SHOULDERS (shoulder) | Triceps | 10 | 90 |
| `lateral-raise` | Lateral raise | DUMBBELLS | PER_HAND | SHOULDERS (shoulder) | Upper traps (BACK: traps) | 12 | 60 |
| `triceps-pushdown` | Triceps pushdown | CABLE | TOTAL | TRICEPS (tricep) | Forearms | 12 | 60 |
| `push-up` | Push-up | BODYWEIGHT | BODYWEIGHT | CHEST (chest) | Shoulders, Triceps, Core | 12 | 60 |
| `dumbbell-row` | Dumbbell row | DUMBBELLS | PER_HAND | BACK (lats, upper) | Biceps, Forearms | 10 | 90 |
| `barbell-squat` | Barbell squat | BARBELL | TOTAL | QUADS (quad) | Glutes, Hamstrings, Lower back | 8 | 120 |
| `biceps-curl` | Biceps curl | DUMBBELLS | PER_HAND | BICEPS (bicep) | Forearms | 12 | 60 |
| `incline-bench-press` | Incline bench press | BARBELL | TOTAL | CHEST (chest) | Shoulders, Triceps | 8 | 90 |
| `chest-fly` | Cable chest fly | CABLE | PER_HAND | CHEST (chest) | Shoulders | 12 | 60 |
| `chest-press-machine` | Chest press machine | MACHINE | TOTAL | CHEST (chest) | Shoulders, Triceps | 10 | 90 |
| `overhead-press` | Overhead press | BARBELL | TOTAL | SHOULDERS (shoulder) | Triceps, Upper traps | 8 | 90 |
| `rear-delt-fly` | Rear delt fly | DUMBBELLS | PER_HAND | SHOULDERS (shoulder) | Upper back | 12 | 60 |
| `face-pull` | Face pull | CABLE | TOTAL | SHOULDERS (shoulder) | Upper back, Upper traps | 15 | 60 |
| `pull-up` | Pull-up | BODYWEIGHT | BODYWEIGHT | BACK (lats, upper) | Biceps, Forearms | 8 | 90 |
| `lat-pulldown` | Lat pulldown | CABLE | TOTAL | BACK (lats, upper) | Biceps, Forearms | 10 | 90 |
| `seated-cable-row` | Seated cable row | CABLE | TOTAL | BACK (lats, upper) | Biceps, Forearms | 10 | 90 |
| `barbell-row` | Barbell row | BARBELL | TOTAL | BACK (lats, upper) | Biceps, Lower back | 8 | 90 |
| `deadlift` | Deadlift | BARBELL | TOTAL | BACK (lower, traps) | Glutes, Hamstrings, Forearms | 5 | 180 |
| `back-extension` | Back extension | BODYWEIGHT | BODYWEIGHT | BACK (lower) | Glutes, Hamstrings | 12 | 60 |
| `barbell-curl` | Barbell curl | BARBELL | TOTAL | BICEPS (bicep) | Forearms | 10 | 60 |
| `hammer-curl` | Hammer curl | DUMBBELLS | PER_HAND | BICEPS (bicep) | Forearms | 12 | 60 |
| `overhead-triceps-extension` | Overhead triceps extension | CABLE | TOTAL | TRICEPS (tricep) | none | 12 | 60 |
| `dip` | Dip | BODYWEIGHT | BODYWEIGHT | TRICEPS (tricep) | Chest, Shoulders | 10 | 90 |
| `leg-press` | Leg press | MACHINE | TOTAL | QUADS (quad) | Glutes, Hamstrings | 10 | 120 |
| `leg-extension` | Leg extension | MACHINE | TOTAL | QUADS (quad) | none | 12 | 60 |
| `walking-lunge` | Walking lunge | DUMBBELLS | PER_HAND | QUADS (quad) | Glutes, Hamstrings, Inner thighs | 10 | 90 |
| `goblet-squat` | Goblet squat | KETTLEBELL | TOTAL | QUADS (quad) | Glutes, Core | 12 | 90 |
| `romanian-deadlift` | Romanian deadlift | BARBELL | TOTAL | HAMSTRINGS (ham) | Glutes, Lower back | 8 | 120 |
| `leg-curl` | Leg curl | MACHINE | TOTAL | HAMSTRINGS (ham) | Calves | 12 | 60 |
| `hip-thrust` | Hip thrust | BARBELL | TOTAL | GLUTES (glute) | Hamstrings | 10 | 90 |
| `glute-bridge` | Glute bridge | BODYWEIGHT | BODYWEIGHT | GLUTES (glute) | Hamstrings | 15 | 60 |
| `standing-calf-raise` | Standing calf raise | MACHINE | TOTAL | CALVES (calves) | none | 15 | 60 |
| `cable-crunch` | Cable crunch | CABLE | TOTAL | CORE (abs) | Obliques | 12 | 60 |
| `hanging-leg-raise` | Hanging leg raise | BODYWEIGHT | BODYWEIGHT | CORE (abs) | Obliques | 12 | 60 |
| `band-pull-apart` | Band pull-apart | BAND | BODYWEIGHT | SHOULDERS (shoulder) | Upper back | 15 | 45 |

A secondary name equal to a group label uses all of that group's keys. The others: Upper traps = BACK `traps`; Upper back = BACK `upper`;
Lower back = BACK `lower`; Obliques = CORE `oblique`. For `cable-crunch` and `hanging-leg-raise` the secondary is in the primary group;
that is allowed because the keys differ.

Timed holds (plank) and custom exercises are not in this version.

## 4. Derived values

**Estimated minutes** of a workout: `sum over exercises of (sets x (45 + restSec) + 180)` seconds, rounded to the nearest 5 minutes. No
exercises gives 0. Push day gives 45.

**Plan week** on a date: weeks between the Monday of `startDate` and the Monday of the date, plus 1. The plan ends on the Sunday of week
`durationWeeks`. Start 7 December, 6 weeks: 22 December is week 3.

**Completed set:** `completed_at` is set and the session is `FINISHED`. Nothing else counts anywhere, so an in-progress workout does not
change history, bests or coverage until it is finished.

**Planned sets by group:** each plan exercise adds its `sets` once, to its primary group. Secondary muscles add nothing.

**Coverage of a week:**

- `plannedSets`: from the active plan's workouts. 0 when the plan does not run in that week. In a plan's first week, days before
  `startDate` do not count.
- `completedSets`: completed sets, by the primary group stored in the session, for every finished session with a `localDate` in the week.
  Extra sets and workouts outside the plan count here.
- These are two fields. Never add them, cap one by the other, or fill one from the other.

**Workouts done in a week:** `completedWorkouts` is all finished sessions. `completedPlannedWorkouts` is the number of *different* workouts
of the active plan with a finished session that week, so doing Push day twice counts once. The "1 / 4" on the Training tab is
`completedPlannedWorkouts / plannedWorkouts`.

**Personal best** for an exercise: the completed set with the highest `kg`, then the highest `reps`, then the earliest. A finished session
has a new best when its top set beats the best of all sessions that started earlier: more `kg`, or equal `kg` with more reps. The first
session with an exercise is a starting point, not a best. `kg` is per hand for `PER_HAND`, as displayed.

**Previous sets:** the completed sets of the same exercise in the latest finished session that started before this one, in order.

## 5. API

### Exercises

`GET /exercises?group=CHEST&equipment=BARBELL&q=press` — all filters optional; `group` and `equipment` may repeat. Values of one filter are
OR, different filters are AND. `group` matches the primary group. Sorted by name. Inactive exercises are left out.

```json
[{
  "id": "bench-press", "name": "Bench press", "equipment": "BARBELL", "loadMode": "TOTAL",
  "primary": { "group": "CHEST", "label": "Chest", "mapKeys": ["chest"] },
  "secondary": [
    { "group": "SHOULDERS", "label": "Shoulders", "mapKeys": ["shoulder"] },
    { "group": "TRICEPS", "label": "Triceps", "mapKeys": ["tricep"] }
  ],
  "defaults": { "sets": 3, "reps": 8, "restSec": 90 }
}]
```

`GET /exercises/{id}` returns one, inactive included.

The client should load the full list once and filter locally. Selection is a set of ids kept apart from the filter, so filtering never drops
a selected exercise.

`GET /exercises/{id}/history?from=&to=` (at most 366 days):

```json
{
  "exerciseId": "bench-press",
  "best": { "kg": 60, "reps": 8, "date": "2026-12-22", "sessionId": "..." },
  "changeKg": 10,
  "sessions": [
    { "sessionId": "...", "date": "2026-12-22", "topSet": { "kg": 60, "reps": 8 }, "completedSets": 3, "volumeKg": 1440, "best": true }
  ]
}
```

`sessions` is newest first and has only sessions with a completed set. `best` is the all-time best, also outside the range; null without
history. The session flag marks that one session. `changeKg` is the newest minus the oldest top set in the range; null with fewer than two
sessions.

### Plans

A plan is read and written as one document.

```json
{
  "id": "uuid", "name": "Strength split", "startDate": "2026-12-07", "durationWeeks": 6, "active": true, "version": 3,
  "workouts": [
    {
      "id": "uuid", "dayOfWeek": 2, "name": "Push day",
      "exercises": [
        { "id": "uuid", "exerciseId": "bench-press", "sets": 3, "reps": 8, "restSec": 90, "targetKg": 60 }
      ],
      "estimatedMin": 45, "setCount": 15
    }
  ],
  "summary": {
    "daysPerWeek": 4, "exerciseCount": 20, "setCount": 60, "endDate": "2027-01-17",
    "plannedSetsByGroup": [ { "group": "BACK", "sets": 12 } ]
  }
}
```

`estimatedMin`, `setCount`, `summary` and `version` are server output. On input they are ignored, except `version` on `PUT`.

- Array order is the exercise order. There is no position field.
- Training days are the `dayOfWeek` values. Weekly sessions is their count. There is one workout per day at most.
- Workouts are returned by day. `plannedSetsByGroup` is ordered by sets descending, then by the group order of section 2, without zeros.
- The client creates ids for workouts and exercises and keeps them when editing or moving, so history stays linked.

| Call | Behaviour |
|---|---|
| `GET /plans` | Full documents, active first, then newest |
| `GET /plans/{id}` | One plan |
| `POST /plans` | Body plus `saveId`. **201**. If this user already has the id, **200** with the stored plan and no change. The user's first plan becomes active |
| `PUT /plans/{id}` | Body plus `version` and `saveId`. Replaces everything. **409** `STALE_VERSION` if the version differs. If `saveId` equals the last one saved, **200** with the stored plan |
| `POST /plans/{id}/activate` | Makes it the only active plan. Idempotent |
| `DELETE /plans/{id}` | **204**, also when it is already gone. Sessions stay. No other plan becomes active |

`active` in a `POST` or `PUT` body is ignored. Use `activate`.

Limits: name 1–80 characters after trimming, 1–7 workouts, at most 30 exercises per workout. A workout may have no exercises, so a new day can
be saved as a draft; it still counts as a training day but it cannot be started. An unknown exercise id is **400** `UNKNOWN_EXERCISE`.

### Sessions

```json
{
  "id": "uuid", "status": "IN_PROGRESS", "revision": 7,
  "planId": "uuid", "planWorkoutId": "uuid", "planName": "Strength split",
  "name": "Push day", "localDate": "2026-12-22", "startedAt": "2026-12-22T08:00:00Z", "finishedAt": null,
  "exercises": [
    {
      "id": "uuid", "exerciseId": "bench-press", "loadMode": "TOTAL", "primaryGroup": "CHEST",
      "plannedSets": 3, "plannedReps": 8, "restSec": 90,
      "sets": [ { "id": "uuid", "kg": 60, "reps": 8, "completedAt": "2026-12-22T08:03:00Z" } ],
      "previousSets": [ { "kg": 57.5, "reps": 8 } ]
    }
  ],
  "summary": null
}
```

**`POST /sessions`** `{ "id", "planWorkoutId": "uuid or null", "name": "only without a plan", "startedAt", "localDate" }`

- Copies the plan workout: one set per planned set, `reps` from the plan, `kg` from `targetKg`, else from the previous set at the same
  position, else from the last previous set, else null (0 for `BODYWEIGHT`). Returns **201** with revision 1.
- Same id again: **200** with the stored session.
- Another workout is in progress: **409** `ACTIVE_SESSION_EXISTS` with `activeSessionId`. The UI offers Resume or Discard.
- Empty plan workout: **400** `EMPTY_WORKOUT`. Without a plan, `exercises` starts empty.
- `localDate` must be within one day of `startedAt` in UTC.

**`GET /sessions/active`** — `{"session": {...}}` or `{"session": null}`.

**`PUT /sessions/{id}`** saves the whole in-progress document. The client sends `revision`, `exercises` (with `sets`) and nothing else that
can change.

- `revision` greater than stored: save, return the stored document.
- Equal: no change, return the stored document. This is a retry.
- Lower: **409** `STALE_REVISION` with the stored document in `session`.
- Finished or discarded: **409** `SESSION_CLOSED`.
- `loadMode`, `primaryGroup` and `plannedSets` are taken from the stored row, or from the catalogue with `plannedSets = 0` for a new exercise.
- A completed set needs `kg` and `reps >= 1`: **400** `INCOMPLETE_SET`. For `BODYWEIGHT` a missing `kg` is stored as 0.
- Limits: 50 exercises, 50 sets each.

**`POST /sessions/{id}/finish`** `{ "revision", "finishedAt", "exercises": [...] }`

- Saves the given document and finishes in one transaction, so an earlier failed autosave does not matter. Returns the session with `summary`.
- Already finished: **200** with the stored result and no change, whatever the body says. Lock the row, so two calls at once finish once.
- Lower `revision` than stored: **409** `STALE_REVISION`. Equal is accepted here.
- No completed set: **400** `NO_COMPLETED_SETS`. The UI offers Discard.
- `finishedAt` must be after `startedAt` and at most 24 hours later.
- Sets that were not completed are kept but never counted.

```json
"summary": {
  "durationSec": 2652, "completedSets": 15, "plannedSets": 15, "volumeKg": 4512,
  "setsByGroup": [ { "group": "CHEST", "completedSets": 6 } ],
  "personalBests": [ { "exerciseId": "bench-press", "kg": 60, "reps": 8, "previousKg": 57.5, "previousReps": 8 } ]
}
```

**`GET /sessions/{id}`** — in progress or finished. `summary` is computed on read for finished sessions.

**`GET /sessions?from=&to=&limit=20&before=`** — finished sessions, newest first, `limit` up to 100. `before` is the `nextBefore` value of the
previous page. Returns `{"items": [...], "nextBefore": "opaque or null"}`. An item has `id`, `name`, `planName`, `planWorkoutId`, `localDate`,
`startedAt`, `durationSec`, `completedSets`, `volumeKg` and `firstExerciseId` (for the picture).

**`DELETE /sessions/{id}`** — **204**, also when repeated. Sets the status to `DISCARDED` and removes the exercises and sets. The row stays so a
late autosave gets `SESSION_CLOSED` and cannot bring the workout back.

### Weeks and coverage

**`GET /weeks?to=2026-12-22&count=6`** — `count` 1–53 weeks, oldest first, the last one containing `to`. Empty weeks are included.

```json
[{
  "weekStart": "2026-12-21", "weekEnd": "2026-12-27",
  "completedWorkouts": 2, "completedPlannedWorkouts": 2, "plannedWorkouts": 4,
  "durationSec": 5772, "completedSets": 27, "volumeKg": 9192,
  "completedDates": ["2026-12-21", "2026-12-22"]
}]
```

**`GET /coverage?weekStart=2026-12-21`** — must be a Monday, else **400**.

```json
{
  "weekStart": "2026-12-21", "planId": "uuid or null",
  "plannedTotal": 60, "completedTotal": 27,
  "groups": [ { "group": "BACK", "plannedSets": 12, "completedSets": 0 } ]
}
```

Groups with both values 0 are left out. Order: planned descending, then completed descending, then section 2 order. For a plan that is not
active, use `summary.plannedSetsByGroup` of that plan.

Map colours by sets: 0 neutral, 1–5 light, 6–8 medium, 9 or more dark. The view says which of the two values it shows.

### Internal

`DELETE /internal/users/{userId}/data` with `X-Internal-Api-Key`: deletes all plans and sessions of the user, **204**, idempotent. A missing or wrong
key is **401**. Not routed by the gateway.

## 6. In-progress workouts on the client

- Keep the session in one store above the router, and write it to `localStorage` under a key containing the user id on **every** change.
  Clear it on finish, discard and account deletion.
- Every edit, completion, undo and added set is a local change that raises `revision` by 1. Save with `PUT` about one second later, and
  retry on reconnect. The screen never waits for the server.
- One tap makes one change. Undo clears `completedAt` and keeps `kg` and `reps`.
- On start, compare the local copy with `GET /sessions/active`. Same id: the higher revision wins. Local only: if the server says
  `SESSION_CLOSED` or 404, drop it. Server only: resume it.
- **Rest timer:** store `{ endsAt, durationSec, sessionExerciseId }`. Remaining is `max(0, endsAt - now)`, recalculated on every tick and on
  resume. Never count ticks. +15 s adds to `endsAt` and `durationSec`. Skip clears it. Completing a set starts it with that exercise's `restSec`;
  undoing that set clears it.
- Elapsed time is `now - startedAt`.
- On finish, keep the document until the server answers 2xx. On failure, keep it and offer retry with the same id.

## 7. Sample plan for tests

Every exercise has 3 sets.

| Day | Workout | Exercises |
|---|---|---|
| 1 Mon | Legs | `barbell-squat`, `leg-press`, `romanian-deadlift`, `hip-thrust` |
| 2 Tue | Push day | `bench-press`, `incline-dumbbell-press`, `shoulder-press`, `lateral-raise`, `triceps-pushdown` |
| 4 Thu | Pull day | `dumbbell-row`, `lat-pulldown`, `seated-cable-row`, `biceps-curl`, `hammer-curl` |
| 6 Sat | Full body | `push-up`, `overhead-press`, `leg-extension`, `leg-curl`, `pull-up`, `cable-crunch` |

20 exercises, 60 sets: Back 12, Chest 9, Shoulders 9, Quads 9, Biceps 6, Hamstrings 6, Triceps 3, Core 3, Glutes 3. This is the fixture's
`weeklyPlannedSetsByPrimary`.

## 8. Required tests

1. The sample plan survives create, reopen, reorder, day change and save. Totals match section 7.
2. `POST /plans` twice gives one plan. `PUT` twice with one `saveId` gives one version step. A stale version gives 409.
3. Swapping the days of two workouts, or two exercise positions, does not break a unique constraint.
4. Start, save, retry a save, send an old revision, undo and complete again: one set, one completion.
5. The fixture workout, after a 57.5 kg bench session with equal weights elsewhere, gives 15 sets, 4512 kg, a bench subtotal of 1440 kg, 2652 s, and
   exactly one best: bench press, 57.5 → 60.
6. Finish twice, and twice at the same time: one session and the same summary. A save after finish or discard gives `SESSION_CLOSED`.
7. A second active session gives `ACTIVE_SESSION_EXISTS`.
8. Coverage keeps planned 60 while completed follows finished sets only. In-progress, discarded and incomplete sets count nowhere.
9. Deleting a session restores the earlier best.
10. A second user gets 404 or 409 on every plan and session path, including child ids inside a document.
11. Internal delete needs the key, removes everything and can be repeated.
12. Every catalogue row uses known enums, and its primary keys belong to its primary group.
