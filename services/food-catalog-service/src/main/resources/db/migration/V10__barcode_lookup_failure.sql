-- Record failed barcode lookups (cache, DB, submissions, and OFF all missed) so catalog gaps can be filled.
-- Uses V10 because V9__product_trgm.sql already exists in db/migration-postgresql/.
CREATE TABLE barcode_lookup_failure (
    id         UUID PRIMARY KEY,
    barcode    VARCHAR(32) NOT NULL,
    user_id    UUID,
    failed_at  TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_barcode_lookup_failure_failed_at ON barcode_lookup_failure (failed_at DESC);
CREATE INDEX idx_barcode_lookup_failure_barcode ON barcode_lookup_failure (barcode);
