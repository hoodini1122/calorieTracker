CREATE TABLE exercise (
    id               VARCHAR(64)  PRIMARY KEY,
    name             VARCHAR(120) NOT NULL,
    equipment        VARCHAR(16)  NOT NULL,
    load_mode        VARCHAR(16)  NOT NULL,
    primary_group    VARCHAR(16)  NOT NULL,
    primary_keys     TEXT[]       NOT NULL,
    default_sets     SMALLINT     NOT NULL,
    default_reps     SMALLINT     NOT NULL,
    default_rest_sec SMALLINT     NOT NULL,
    active           BOOLEAN      NOT NULL DEFAULT TRUE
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
    id              UUID         PRIMARY KEY,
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
    id           UUID        PRIMARY KEY,
    plan_id      UUID        NOT NULL REFERENCES training_plan(id) ON DELETE CASCADE,
    day_of_week  SMALLINT    NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    name         VARCHAR(80) NOT NULL,
    CONSTRAINT uq_plan_day UNIQUE (plan_id, day_of_week) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE plan_exercise (
    id              UUID         PRIMARY KEY,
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
    id               UUID         PRIMARY KEY,
    user_id          UUID         NOT NULL,
    status           VARCHAR(16)  NOT NULL,
    plan_id          UUID         NULL,
    plan_workout_id  UUID         NULL,
    plan_name        VARCHAR(80)  NULL,
    name             VARCHAR(80)  NOT NULL,
    local_date       DATE         NOT NULL,
    started_at       TIMESTAMPTZ  NOT NULL,
    finished_at      TIMESTAMPTZ  NULL,
    revision         INTEGER      NOT NULL,
    updated_at       TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_session_user_date ON workout_session (user_id, local_date DESC, started_at DESC);
CREATE UNIQUE INDEX uq_session_one_active ON workout_session (user_id) WHERE status = 'IN_PROGRESS';

CREATE TABLE session_exercise (
    id             UUID        PRIMARY KEY,
    session_id     UUID        NOT NULL REFERENCES workout_session(id) ON DELETE CASCADE,
    exercise_id    VARCHAR(64) NOT NULL REFERENCES exercise(id),
    position       SMALLINT    NOT NULL,
    load_mode      VARCHAR(16) NOT NULL,
    primary_group  VARCHAR(16) NOT NULL,
    planned_sets   SMALLINT    NOT NULL,
    planned_reps   SMALLINT    NULL,
    rest_sec       SMALLINT    NOT NULL
);
CREATE INDEX idx_session_exercise ON session_exercise (session_id, position);
CREATE INDEX idx_session_exercise_history ON session_exercise (exercise_id, session_id);

CREATE TABLE session_set (
    id                  UUID         PRIMARY KEY,
    session_exercise_id UUID         NOT NULL REFERENCES session_exercise(id) ON DELETE CASCADE,
    position            SMALLINT     NOT NULL,
    kg                  NUMERIC(6,2) NULL CHECK (kg >= 0),
    reps                SMALLINT     NULL CHECK (reps BETWEEN 0 AND 999),
    completed_at        TIMESTAMPTZ  NULL,
    CONSTRAINT ck_completed CHECK (completed_at IS NULL OR (kg IS NOT NULL AND reps >= 1))
);
CREATE INDEX idx_session_set ON session_set (session_exercise_id, position);
