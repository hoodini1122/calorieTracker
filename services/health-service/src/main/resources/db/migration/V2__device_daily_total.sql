CREATE TABLE hc_device_daily_total (
    user_id     UUID        NOT NULL,
    metric      VARCHAR(32) NOT NULL,
    local_date  DATE        NOT NULL,
    value_sum   NUMERIC     NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, metric, local_date)
);
