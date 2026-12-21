package com.nutritrack.health.service;

import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HealthReadRepository;
import com.nutritrack.health.persistence.HealthReadRepository.ExerciseSessionRow;
import com.nutritrack.health.persistence.HealthReadRepository.HeartRateBucketRow;
import com.nutritrack.health.persistence.HealthReadRepository.LatestHeartRateSample;
import com.nutritrack.health.persistence.HealthReadRepository.RollupRow;
import com.nutritrack.health.persistence.HealthReadRepository.SleepSessionRow;
import com.nutritrack.health.persistence.HealthReadRepository.SleepStageDetailRow;
import com.nutritrack.health.persistence.HealthReadRepository.VitalReadingRow;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HealthReadService {

  private static final long MAX_DAILY_DAYS = 366;
  private static final long MAX_DETAIL_DAYS = 92;
  private static final Set<String> ALLOWED_BUCKETS = Set.of("PT1M", "PT5M", "PT15M");
  private static final Set<HealthRecordType> LOW_FREQ_VITALS =
      EnumSet.of(
          HealthRecordType.RESTING_HEART_RATE,
          HealthRecordType.HRV_RMSSD,
          HealthRecordType.OXYGEN_SATURATION,
          HealthRecordType.RESPIRATORY_RATE,
          HealthRecordType.BLOOD_PRESSURE,
          HealthRecordType.BODY_TEMPERATURE);

  private final HealthReadRepository readRepository;

  public HealthReadService(HealthReadRepository readRepository) {
    this.readRepository = readRepository;
  }

  @Transactional(readOnly = true)
  public DailySeries getDaily(
      UUID userId, LocalDate from, LocalDate to, List<HealthMetric> metrics) {
    validateDateRange(from, to, MAX_DAILY_DAYS);
    if (metrics == null || metrics.isEmpty()) {
      throw new IllegalArgumentException("At least one metric is required");
    }

    List<RollupRow> rows = readRepository.findRollups(userId, metrics, from, to);
    Map<LocalDate, Map<HealthMetric, MetricSummary>> byDate = new HashMap<>();
    for (RollupRow row : rows) {
      BigDecimal avg =
          row.valueCount() > 0
              ? row.valueSum().divide(BigDecimal.valueOf(row.valueCount()), 4, RoundingMode.HALF_UP)
              : null;
      byDate
          .computeIfAbsent(row.localDate(), k -> new HashMap<>())
          .put(
              row.metric(),
              new MetricSummary(
                  row.valueSum(), row.valueMin(), row.valueMax(), avg, row.valueCount()));
    }

    List<DailyPoint> days = new ArrayList<>();
    for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
      Map<HealthMetric, MetricSummary> dayMap = byDate.getOrDefault(d, Map.of());
      Map<String, MetricSummary> ordered = new LinkedHashMap<>();
      for (HealthMetric m : metrics) {
        ordered.put(m.name(), dayMap.get(m));
      }
      days.add(new DailyPoint(d, ordered));
    }
    return new DailySeries(from, to, days);
  }

  @Transactional(readOnly = true)
  public List<SleepSessionRow> getSleepSessions(UUID userId, LocalDate from, LocalDate to) {
    validateDateRange(from, to, MAX_DETAIL_DAYS);
    return readRepository.findSleepSessions(userId, from, to);
  }

  @Transactional(readOnly = true)
  public List<SleepStageDetailRow> getSleepStages(UUID userId, long recordId) {
    if (!readRepository.sleepSessionOwnedByUser(userId, recordId)) {
      throw new ResourceNotFoundException("Sleep session not found");
    }
    return readRepository.findSleepStages(recordId);
  }

  @Transactional(readOnly = true)
  public List<HeartRateBucketRow> getHeartRateIntraday(
      UUID userId, LocalDate date, String zone, String bucket) {
    if (date == null) {
      throw new IllegalArgumentException("date is required");
    }
    ZoneId zoneId = LocalDateAttribution.resolveZone(zone);
    String normalizedBucket =
        bucket == null || bucket.isBlank() ? "PT5M" : bucket.trim().toUpperCase(Locale.ROOT);
    if (!ALLOWED_BUCKETS.contains(normalizedBucket)) {
      throw new IllegalArgumentException("bucket must be one of PT1M, PT5M, PT15M");
    }
    Instant startOfDay = date.atStartOfDay(zoneId).toInstant();
    Instant startOfNextDay = date.plusDays(1).atStartOfDay(zoneId).toInstant();
    return readRepository.findHeartRateIntraday(userId, startOfDay, startOfNextDay, normalizedBucket);
  }

  @Transactional(readOnly = true)
  public List<VitalReadingRow> getVitals(
      UUID userId, HealthRecordType type, LocalDate from, LocalDate to) {
    if (type == HealthRecordType.HEART_RATE) {
      throw new IllegalArgumentException(
          "HEART_RATE is not served by /vitals; use /api/health/heart-rate/intraday");
    }
    if (!LOW_FREQ_VITALS.contains(type)) {
      throw new IllegalArgumentException("Not a vital record type: " + type);
    }
    validateDateRange(from, to, MAX_DETAIL_DAYS);
    return readRepository.findVitals(userId, type, from, to);
  }

  @Transactional(readOnly = true)
  public List<LatestVitalItem> getLatestVitals(UUID userId) {
    List<LatestVitalItem> result = new ArrayList<>();
    for (VitalReadingRow row : readRepository.findLatestLowFreqVitals(userId)) {
      result.add(
          new LatestVitalItem(
              row.recordType().name(),
              row.startTime(),
              row.value(),
              row.value2(),
              row.subtype(),
              row.location(),
              row.dataOrigin()));
    }
    Optional<LatestHeartRateSample> latestHr = readRepository.findLatestHeartRateSample(userId);
    latestHr.ifPresent(
        hr ->
            result.add(
                new LatestVitalItem(
                    HealthRecordType.HEART_RATE.name(),
                    hr.sampleTime(),
                    BigDecimal.valueOf(hr.bpm()),
                    null,
                    null,
                    null,
                    null)));
    return result;
  }

  @Transactional(readOnly = true)
  public List<ExerciseSessionRow> getExerciseSessions(UUID userId, LocalDate from, LocalDate to) {
    validateDateRange(from, to, MAX_DETAIL_DAYS);
    return readRepository.findExerciseSessions(userId, from, to);
  }

  private static void validateDateRange(LocalDate from, LocalDate to, long maxDaysInclusive) {
    if (from == null || to == null) {
      throw new IllegalArgumentException("from and to dates are required");
    }
    if (from.isAfter(to)) {
      throw new IllegalArgumentException("from must not be after to");
    }
    long days = ChronoUnit.DAYS.between(from, to) + 1;
    if (days > maxDaysInclusive) {
      throw new IllegalArgumentException(
          "Date range exceeds maximum of " + maxDaysInclusive + " days");
    }
  }

  public record DailySeries(LocalDate from, LocalDate to, List<DailyPoint> days) {}

  public record DailyPoint(LocalDate date, Map<String, MetricSummary> metrics) {}

  public record MetricSummary(
      BigDecimal sum, BigDecimal min, BigDecimal max, BigDecimal avg, int count) {}

  public record LatestVitalItem(
      String recordType,
      Instant time,
      BigDecimal value,
      BigDecimal value2,
      Short subtype,
      Short location,
      String dataOrigin) {}
}
