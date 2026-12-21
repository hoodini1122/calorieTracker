package com.nutritrack.health.service;

import com.nutritrack.health.domain.HealthRecordType;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;

public final class LocalDateAttribution {

  private LocalDateAttribution() {}

  public static ZoneId resolveZone(String zoneId) {
    if (zoneId == null || zoneId.isBlank()) {
      throw new IllegalArgumentException("zone is required");
    }
    try {
      return ZoneId.of(zoneId.trim());
    } catch (DateTimeException ex) {
      throw new IllegalArgumentException("Invalid zone: " + zoneId);
    }
  }

  public static LocalDate attribute(
      HealthRecordType type,
      Instant start,
      Instant end,
      Integer startOffsetSec,
      Integer endOffsetSec,
      ZoneId fallbackZone) {
    if (type == HealthRecordType.SLEEP_SESSION) {
      ZoneId zone = resolveOffsetOrFallback(endOffsetSec, fallbackZone);
      return end.atZone(zone).toLocalDate();
    }
    ZoneId zone = resolveOffsetOrFallback(startOffsetSec, fallbackZone);
    return start.atZone(zone).toLocalDate();
  }

  private static ZoneId resolveOffsetOrFallback(Integer offsetSec, ZoneId fallbackZone) {
    if (offsetSec == null) {
      return fallbackZone;
    }
    return ZoneOffset.ofTotalSeconds(offsetSec);
  }
}
