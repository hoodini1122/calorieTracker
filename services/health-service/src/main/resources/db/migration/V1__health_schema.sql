CREATE TABLE hc_record (
    id                BIGSERIAL PRIMARY KEY,
    user_id           UUID         NOT NULL,
    hc_record_id      VARCHAR(64)  NOT NULL,          -- Health Connect metadata.id
    record_type       VARCHAR(32)  NOT NULL,          -- enum HealthRecordType
    start_time        TIMESTAMPTZ  NOT NULL,          -- instant records: start = end = time
    end_time          TIMESTAMPTZ  NOT NULL,
    start_offset_sec  INTEGER      NULL,              -- zone offset from the record (nullable in HC)
    end_offset_sec    INTEGER      NULL,
    local_date        DATE         NOT NULL,          -- attribution day, rules in 3.5
    value_a           NUMERIC      NULL,              -- primary value in canonical unit
    value_b           NUMERIC      NULL,              -- diastolic for BP
    subtype           SMALLINT     NULL,              -- exercise type / BP body position
    location          SMALLINT     NULL,              -- measurement location (BP, temperature)
    title             VARCHAR(200) NULL,              -- exercise/sleep title
    data_origin       VARCHAR(255) NOT NULL,          -- metadata.dataOrigin.packageName
    last_modified     TIMESTAMPTZ  NOT NULL,          -- metadata.lastModifiedTime
    received_at       TIMESTAMPTZ  NOT NULL,
    CONSTRAINT uq_hc_record UNIQUE (user_id, hc_record_id)
);
CREATE INDEX idx_hc_record_user_type_date ON hc_record (user_id, record_type, local_date);

CREATE TABLE hc_sleep_stage (
    record_pk   BIGINT      NOT NULL REFERENCES hc_record(id) ON DELETE CASCADE,
    start_time  TIMESTAMPTZ NOT NULL,
    end_time    TIMESTAMPTZ NOT NULL,
    stage       SMALLINT    NOT NULL,                 -- HC STAGE_TYPE_* value
    PRIMARY KEY (record_pk, start_time)
);

CREATE TABLE hc_heart_rate_sample (
    user_id      UUID        NOT NULL,
    sample_time  TIMESTAMPTZ NOT NULL,
    record_pk    BIGINT      NOT NULL,                -- hc_record.id of the HEART_RATE envelope (no FK: delete is explicit, see 4.4)
    bpm          SMALLINT    NOT NULL,
    PRIMARY KEY (user_id, sample_time, record_pk)     -- single index: serves range reads and per-record delete
);

CREATE TABLE health_daily_rollup (
    user_id     UUID        NOT NULL,
    metric      VARCHAR(32) NOT NULL,                 -- enum HealthMetric (list in 4.5)
    local_date  DATE        NOT NULL,
    value_sum   NUMERIC     NOT NULL,
    value_min   NUMERIC     NULL,
    value_max   NUMERIC     NULL,
    value_count INTEGER     NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, metric, local_date)
);

CREATE TABLE hc_sync_state (
    user_id          UUID        NOT NULL,
    record_type      VARCHAR(32) NOT NULL,
    last_batch_at    TIMESTAMPTZ NOT NULL,
    latest_end_time  TIMESTAMPTZ NULL,
    record_count     BIGINT      NOT NULL,
    PRIMARY KEY (user_id, record_type)
);
