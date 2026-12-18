package com.nutritrack.health.web;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/health")
public class HealthSyncController {

  private final JdbcClient jdbcClient;

  public HealthSyncController(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  @GetMapping("/sync/status")
  public List<SyncStatusResponse> getSyncStatus(@AuthenticationPrincipal Jwt jwt) {
    UUID userId = UUID.fromString(jwt.getSubject());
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
                new SyncStatusResponse(
                    rs.getString("record_type"),
                    rs.getTimestamp("last_batch_at").toInstant(),
                    rs.getTimestamp("latest_end_time") == null
                        ? null
                        : rs.getTimestamp("latest_end_time").toInstant(),
                    rs.getLong("record_count")))
        .list();
  }

  public record SyncStatusResponse(
      String recordType, Instant lastBatchAt, Instant latestEndTime, long recordCount) {}
}
