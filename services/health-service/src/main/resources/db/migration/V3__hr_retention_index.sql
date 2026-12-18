-- Partial index for the heart-rate envelope retention delete (RetentionJob).
-- Plain CREATE INDEX: M3 has never been deployed, so hc_record is empty when this runs. If this is
-- ever applied to a populated hc_record, build it out of band with CREATE INDEX CONCURRENTLY during a
-- maintenance window (Flyway's non-transactional CONCURRENTLY run hung in the Testcontainers test).
CREATE INDEX idx_hc_record_hr_end_time
    ON hc_record (end_time)
    WHERE record_type = 'HEART_RATE';
