package com.nutritrack.health.web;

import com.nutritrack.health.service.SyncService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/health")
public class HealthSyncController {

  private final SyncService syncService;

  public HealthSyncController(SyncService syncService) {
    this.syncService = syncService;
  }

  @GetMapping("/sync/status")
  public List<SyncStatusResponse> getSyncStatus(@AuthenticationPrincipal Jwt jwt) {
    UUID userId = requireUserId(jwt);
    return syncService.getSyncStatus(userId).stream()
        .map(
            row ->
                new SyncStatusResponse(
                    row.recordType(), row.lastBatchAt(), row.latestEndTime(), row.recordCount()))
        .toList();
  }

  private static UUID requireUserId(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
      throw new IllegalArgumentException("Missing JWT subject");
    }
    return UUID.fromString(jwt.getSubject());
  }

  public record SyncStatusResponse(
      String recordType, Instant lastBatchAt, Instant latestEndTime, long recordCount) {}
}
