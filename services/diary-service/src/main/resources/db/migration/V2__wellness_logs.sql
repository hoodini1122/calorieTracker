CREATE TABLE sleep_log (
    id             UUID PRIMARY KEY,
    user_id        UUID NOT NULL,
    started_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    ended_at       TIMESTAMP WITH TIME ZONE NOT NULL,
    duration_min   INTEGER NOT NULL,
    quality_score  INTEGER NULL,
    note           TEXT NULL,
    wake_date      DATE NOT NULL,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_sleep_log_user_wake_date ON sleep_log(user_id, wake_date, ended_at DESC);

CREATE TABLE activity_log (
    id              UUID PRIMARY KEY,
    user_id         UUID NOT NULL,
    steps           INTEGER NOT NULL,
    active_minutes  INTEGER NULL,
    logged_at       TIMESTAMP WITH TIME ZONE NOT NULL,
    "day"           DATE NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_activity_log_user_day ON activity_log(user_id, "day", logged_at DESC);

CREATE TABLE mood_log (
    id          UUID PRIMARY KEY,
    user_id     UUID NOT NULL,
    score       INTEGER NOT NULL,
    label       TEXT NULL,
    logged_at   TIMESTAMP WITH TIME ZONE NOT NULL,
    "day"       DATE NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_mood_log_user_day ON mood_log(user_id, "day", logged_at DESC);
