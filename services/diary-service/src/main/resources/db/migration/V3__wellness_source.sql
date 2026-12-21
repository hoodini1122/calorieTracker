ALTER TABLE sleep_log
    ADD COLUMN source VARCHAR(32) NOT NULL DEFAULT 'MANUAL';
ALTER TABLE sleep_log
    ADD COLUMN source_id TEXT NULL;
CREATE UNIQUE INDEX uq_sleep_log_user_source_sourceid
    ON sleep_log(user_id, source, source_id);

ALTER TABLE activity_log
    ADD COLUMN source VARCHAR(32) NOT NULL DEFAULT 'MANUAL';
ALTER TABLE activity_log
    ADD COLUMN source_id TEXT NULL;
CREATE UNIQUE INDEX uq_activity_log_user_source_sourceid
    ON activity_log(user_id, source, source_id);

ALTER TABLE mood_log
    ADD COLUMN source VARCHAR(32) NOT NULL DEFAULT 'MANUAL';
