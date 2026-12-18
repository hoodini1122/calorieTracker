package com.nutritrack.health.persistence;

import com.nutritrack.health.domain.HealthRecordType;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class SyncStateRepository {

  private final JdbcClient jdbcClient;

  public SyncStateRepository(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  public List<SyncStateRow> findByUserId(UUID userId) {
    return jdbcClient
        .sql(
            """
            SELECT record_type, last_batch_at, latest_end_time, record_count
            FROM hc_sync_state
            WHERE user_id = :userId
            ORDER BY record_type
            """)
        .param("userId", userId)
        .query(
            (rs, rowNum) ->
                new SyncStateRow(
                    rs.getString("record_type"),
                    rs.getTimestamp("last_batch_at").toInstant(),
                    rs.getTimestamp("latest_end_time") == null
                        ? null
                        : rs.getTimestamp("latest_end_time").toInstant(),
                    rs.getLong("record_count")))
        .list();
  }

  public void upsertSyncState(UUID userId, HealthRecordType recordType, Instant lastBatchAt) {
    jdbcClient
        .sql(
            """
            INSERT INTO hc_sync_state (user_id, record_type, last_batch_at, latest_end_time, record_count)
            SELECT
              :userId,
              :recordType,
              :lastBatchAt,
              MAX(end_time),
              COUNT(*)
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = :recordType
            ON CONFLICT (user_id, record_type) DO UPDATE SET
              last_batch_at = EXCLUDED.last_batch_at,
              latest_end_time = EXCLUDED.latest_end_time,
              record_count = EXCLUDED.record_count
            """)
        .param("userId", userId)
        .param("recordType", recordType.name())
        .param("lastBatchAt", Timestamp.from(lastBatchAt))
        .update();
  }

  public record SyncStateRow(
      String recordType, Instant lastBatchAt, Instant latestEndTime, long recordCount) {}
}
