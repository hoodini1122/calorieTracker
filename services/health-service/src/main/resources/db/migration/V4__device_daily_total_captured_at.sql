-- Device-side read time of the batch that wrote each daily total. Added in two steps so existing
-- rows (written before this column existed) are backfilled before NOT NULL is enforced.
-- Backfill uses updated_at, the server receipt time of the row's last write.
ALTER TABLE hc_device_daily_total ADD COLUMN captured_at TIMESTAMPTZ;
UPDATE hc_device_daily_total SET captured_at = updated_at WHERE captured_at IS NULL;
ALTER TABLE hc_device_daily_total ALTER COLUMN captured_at SET NOT NULL;
