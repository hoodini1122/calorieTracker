-- A device daily total may be null: "no data" for that day (Health Connect returned no bucket).
-- The row still wins over raw records, so the day shows the empty state rather than a rollup value.
-- V2 and V4 are unchanged; this is a forward migration.
ALTER TABLE hc_device_daily_total ALTER COLUMN value_sum DROP NOT NULL;
