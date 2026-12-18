-- Partial index for the heart-rate envelope retention delete (RetentionJob).
-- Built with CREATE INDEX CONCURRENTLY: reads and writes on hc_record continue during the build.
-- Non-transactional (V3__hr_retention_index.sql.conf) and session-locked (FlywayConfig), so no
-- transaction is held open while it runs. A failed build leaves an INVALID index: drop it with
-- DROP INDEX CONCURRENTLY idx_hc_record_hr_end_time and restart the service.
CREATE INDEX CONCURRENTLY idx_hc_record_hr_end_time
    ON hc_record (end_time)
    WHERE record_type = 'HEART_RATE';
