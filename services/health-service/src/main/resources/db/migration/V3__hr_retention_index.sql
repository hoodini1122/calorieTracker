CREATE INDEX idx_hc_record_hr_end_time
    ON hc_record (end_time)
    WHERE record_type = 'HEART_RATE';
