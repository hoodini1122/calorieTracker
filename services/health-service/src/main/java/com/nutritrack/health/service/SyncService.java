package com.nutritrack.health.service;

import com.nutritrack.health.config.HealthProperties;
import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.DeviceDailyTotalRepository;
import com.nutritrack.health.persistence.HcRecordRepository;
import com.nutritrack.health.persistence.HcRecordRepository.ExistingRecord;
import com.nutritrack.health.persistence.HcRecordRepository.RecordToUpsert;
import com.nutritrack.health.persistence.HcRecordRepository.SleepStageRow;
import com.nutritrack.health.persistence.HcRecordRepository.UpsertOutcome;
import com.nutritrack.health.persistence.HeartRateSampleRepository;
import com.nutritrack.health.persistence.HeartRateSampleRepository.EnvelopeRange;
import com.nutritrack.health.persistence.HeartRateSampleRepository.SampleRow;
import com.nutritrack.health.persistence.SyncStateRepository;
import com.nutritrack.health.persistence.SyncStateRepository.SyncStateRow;
import com.nutritrack.health.web.SyncBatchRequest;
import com.nutritrack.health.web.SyncBatchRequest.DailyTotalItem;
import com.nutritrack.health.web.SyncBatchRequest.SampleItem;
import com.nutritrack.health.web.SyncBatchRequest.StageItem;
import com.nutritrack.health.web.SyncBatchRequest.StaleItem;
import com.nutritrack.health.web.SyncBatchRequest.UpsertItem;
import com.nutritrack.health.web.SyncBatchResponse;
import com.nutritrack.health.web.SyncBatchResponse.RejectedItem;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SyncService {

  private static final int MAX_OFFSET_SEC = 18 * 3600;
  private static final Instant PG_TIMESTAMPTZ_MIN = Instant.parse("-4712-01-01T00:00:00Z");
  private static final Instant PG_TIMESTAMPTZ_MAX = Instant.parse("+294276-12-31T23:59:59Z");

  private static final BigDecimal HR_MIN = BigDecimal.valueOf(20);
  private static final BigDecimal HR_MAX = BigDecimal.valueOf(300);
  private static final BigDecimal SPO2_MIN = BigDecimal.valueOf(50);
  private static final BigDecimal SPO2_MAX = BigDecimal.valueOf(100);
  private static final BigDecimal RR_MIN = BigDecimal.valueOf(3);
  private static final BigDecimal RR_MAX = BigDecimal.valueOf(80);
  private static final BigDecimal SYSTOLIC_MIN = BigDecimal.valueOf(50);
  private static final BigDecimal SYSTOLIC_MAX = BigDecimal.valueOf(300);
  private static final BigDecimal DIASTOLIC_MIN = BigDecimal.valueOf(20);
  private static final BigDecimal DIASTOLIC_MAX = BigDecimal.valueOf(200);
  private static final BigDecimal TEMP_MIN = BigDecimal.valueOf(30);
  private static final BigDecimal TEMP_MAX = BigDecimal.valueOf(45);
  private static final BigDecimal HRV_MIN = BigDecimal.valueOf(1);
  private static final BigDecimal HRV_MAX = BigDecimal.valueOf(500);

  private final HcRecordRepository hcRecordRepository;
  private final HeartRateSampleRepository heartRateSampleRepository;
  private final SyncStateRepository syncStateRepository;
  private final DeviceDailyTotalRepository deviceDailyTotalRepository;
  private final RollupService rollupService;
  private final HealthProperties healthProperties;
  private final Clock clock;

  public SyncService(
      HcRecordRepository hcRecordRepository,
      HeartRateSampleRepository heartRateSampleRepository,
      SyncStateRepository syncStateRepository,
      DeviceDailyTotalRepository deviceDailyTotalRepository,
      RollupService rollupService,
      HealthProperties healthProperties,
      Clock clock) {
    this.hcRecordRepository = hcRecordRepository;
    this.heartRateSampleRepository = heartRateSampleRepository;
    this.syncStateRepository = syncStateRepository;
    this.deviceDailyTotalRepository = deviceDailyTotalRepository;
    this.rollupService = rollupService;
    this.healthProperties = healthProperties;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public List<SyncStateRow> getSyncStatus(UUID userId) {
    return syncStateRepository.findByUserId(userId);
  }

  @Transactional
  public SyncBatchResponse ingest(UUID userId, HealthRecordType type, SyncBatchRequest request) {
    ZoneId fallbackZone = LocalDateAttribution.resolveZone(request.zone());
    List<UpsertItem> upserts = request.upserts() == null ? List.of() : request.upserts();
    List<String> rawDeletions = request.deletions() == null ? List.of() : request.deletions();
    List<DailyTotalItem> dailyTotals =
        request.dailyTotals() == null ? List.of() : request.dailyTotals();

    List<StaleItem> staleClaims = request.staleIds() == null ? List.of() : request.staleIds();

    validateBatchShape(type, upserts, dailyTotals);
    validateBatchCaps(upserts, rawDeletions, dailyTotals, staleClaims);

    List<String> requestedDeletions = rawDeletions.stream().distinct().toList();

    hcRecordRepository.acquireUserLock(userId);

    // Resync sweep: a claim removes its row only if the stored lastModified still equals the claimed one, so a
    // row another device has since written survives. Matches join the batch's own deletions, in this transaction.
    Set<String> deletionSet = new LinkedHashSet<>(requestedDeletions);
    deletionSet.addAll(hcRecordRepository.findIdsMatchingClaims(userId, staleClaims));
    List<String> deletions = List.copyOf(deletionSet);

    Instant now = clock.instant();
    Instant maxAllowedStart = now.plus(healthProperties.sync().maxFutureSkew());
    Instant capturedAt = null;
    if (!dailyTotals.isEmpty()) {
      Instant readAt = request.totalsReadAt();
      if (readAt == null) {
        throw new IllegalArgumentException(
            "totalsReadAt is required in the batch body whenever dailyTotals is not empty. Send the time the device"
                + " read its daily totals as an ISO-8601 UTC instant, for example \"2026-12-18T19:02:00Z\".");
      }
      if (isOutsidePgTimestamptz(readAt)) {
        throw new IllegalArgumentException(
            "totalsReadAt is outside the range PostgreSQL stores (about years -4712 to 294276). Send the device's"
                + " read time as an ISO-8601 UTC instant, for example \"2026-12-18T19:02:00Z\".");
      }
      if (readAt.isAfter(maxAllowedStart)) {
        throw new IllegalArgumentException(
            "totalsReadAt is more than 24 hours after the server clock (the limit is PT24H). Check the device clock;"
                + " totalsReadAt is the device's read time for this batch, not a future date.");
      }
      // Within the skew allowance a future read time is clamped to receipt time.
      capturedAt = readAt.isAfter(now) ? now : readAt;
    }

    List<RejectedItem> rejected = new ArrayList<>();
    Map<String, UpsertItem> dedupedById = new LinkedHashMap<>();
    int intraBatchStale = 0;

    for (UpsertItem item : upserts) {
      String rejectionReason = validateItem(type, item, maxAllowedStart);
      if (rejectionReason != null) {
        rejected.add(new RejectedItem(item.id(), rejectionReason));
        continue;
      }
      UpsertItem prev = dedupedById.get(item.id());
      if (prev == null) {
        dedupedById.put(item.id(), item);
      } else {
        intraBatchStale++;
        if (item.lastModified().isAfter(prev.lastModified())) {
          dedupedById.put(item.id(), item);
        }
      }
    }

    List<String> candidateIds = List.copyOf(dedupedById.keySet());
    Map<String, ExistingRecord> existingById =
        hcRecordRepository.findExistingByRecordIds(userId, candidateIds);

    List<UpsertItem> validItems = new ArrayList<>(dedupedById.size());
    for (UpsertItem item : dedupedById.values()) {
      ExistingRecord existing = existingById.get(item.id());
      if (existing != null && existing.recordType() != type) {
        rejected.add(
            new RejectedItem(
                item.id(), "record_id belongs to another record_type: " + existing.recordType()));
        continue;
      }
      validItems.add(item);
    }

    List<RecordToUpsert> toUpsert =
        validItems.stream()
            .map(
                item ->
                    new RecordToUpsert(
                        item.id(),
                        type,
                        item.start(),
                        item.end(),
                        item.startOffsetSec(),
                        item.endOffsetSec(),
                        LocalDateAttribution.attribute(
                            type,
                            item.start(),
                            item.end(),
                            item.startOffsetSec(),
                            item.endOffsetSec(),
                            fallbackZone),
                        item.value(),
                        item.value2(),
                        item.subtype(),
                        item.location(),
                        item.title(),
                        item.dataOrigin(),
                        item.lastModified()))
            .toList();

    List<UpsertOutcome> outcomes = hcRecordRepository.upsertBatch(userId, toUpsert, now);
    Map<String, UpsertOutcome> outcomeById =
        outcomes.stream().collect(Collectors.toMap(UpsertOutcome::hcRecordId, o -> o));

    int inserted = 0;
    int updated = 0;
    Set<LocalDate> affectedDates = new TreeSet<>();
    List<LocalDate> supersededDailyTotals = new ArrayList<>();

    for (UpsertOutcome outcome : outcomes) {
      if (outcome.inserted()) {
        inserted++;
      } else {
        updated++;
        ExistingRecord prev = existingById.get(outcome.hcRecordId());
        if (prev != null) {
          affectedDates.add(prev.localDate());
        }
      }
      affectedDates.add(outcome.localDate());
    }
    int skippedStale = intraBatchStale + (validItems.size() - outcomes.size());

    if (type == HealthRecordType.HEART_RATE && !outcomes.isEmpty()) {
      for (UpsertItem item : validItems) {
        UpsertOutcome outcome = outcomeById.get(item.id());
        if (outcome != null) {
          LocalDate endDate =
              LocalDateAttribution.attribute(
                  type,
                  item.end(),
                  item.end(),
                  item.startOffsetSec(),
                  item.endOffsetSec(),
                  fallbackZone);
          addDateRange(affectedDates, outcome.localDate(), endDate);
          ExistingRecord prev = existingById.get(item.id());
          if (prev != null) {
            LocalDate prevEndDate =
                LocalDateAttribution.attribute(
                    type,
                    prev.endTime(),
                    prev.endTime(),
                    prev.startOffsetSec(),
                    null,
                    fallbackZone);
            addDateRange(affectedDates, prev.localDate(), prevEndDate);
          }
        }
      }
      replaceHeartRateSamples(userId, validItems, existingById, outcomeById);
    } else if (type == HealthRecordType.SLEEP_SESSION && !outcomes.isEmpty()) {
      replaceSleepStages(validItems, outcomeById);
    }

    int deleted = 0;
    int deletedUnknown = 0;
    if (!deletions.isEmpty()) {
      Map<String, ExistingRecord> existingDeletions =
          hcRecordRepository.findExistingByRecordIds(userId, deletions);
      List<EnvelopeRange> hrRanges = new ArrayList<>();
      List<Long> deletePks = new ArrayList<>(existingDeletions.size());
      for (ExistingRecord rec : existingDeletions.values()) {
        // SINGLE HOME of the record-type guard for deletions and resync claims. The lookups above do not filter
        // by type (the upsert path needs to see other-type rows), so this check is the only thing that stops a
        // deletion sent to /sync/STEPS from removing a HEART_RATE row. Do not remove it as redundant.
        if (rec.recordType() != type) {
          continue;
        }
        affectedDates.add(rec.localDate());
        deletePks.add(rec.id());
        if (rec.recordType() == HealthRecordType.HEART_RATE) {
          LocalDate recEndDate =
              LocalDateAttribution.attribute(
                  type, rec.endTime(), rec.endTime(), rec.startOffsetSec(), null, fallbackZone);
          addDateRange(affectedDates, rec.localDate(), recEndDate);
          hrRanges.add(new EnvelopeRange(rec.id(), rec.startTime(), rec.endTime()));
        }
      }
      deleted = deletePks.size();
      deletedUnknown = deletions.size() - deleted;
      if (!hrRanges.isEmpty()) {
        heartRateSampleRepository.deleteSamplesForEnvelopes(userId, hrRanges);
      }
      hcRecordRepository.deleteByIds(userId, deletePks);
    }

    if (!dailyTotals.isEmpty()) {
      HealthMetric deviceMetric = HealthMetric.deviceTotalMetricFor(type);
      Map<LocalDate, BigDecimal> totalsByDate = new LinkedHashMap<>();
      LocalDate maxAllowedDate = maxAllowedStart.atZone(fallbackZone).toLocalDate();
      LocalDate minPgDate = LocalDate.of(-4712, 1, 1);
      for (DailyTotalItem item : dailyTotals) {
        if (item.date().isBefore(minPgDate) || item.date().isAfter(maxAllowedDate)) {
          throw new IllegalArgumentException("dailyTotals date out of allowed range: " + item.date());
        }
        totalsByDate.put(item.date(), item.value());
        affectedDates.add(item.date());
      }
      List<LocalDate> written =
          deviceDailyTotalRepository.upsertTotals(
              userId, deviceMetric, totalsByDate, capturedAt, now);
      for (LocalDate date : totalsByDate.keySet()) {
        if (!written.contains(date)) {
          supersededDailyTotals.add(date);
        }
      }
    }

    rollupService.recompute(userId, type, affectedDates, now);

    if (!validItems.isEmpty() || deleted > 0 || !dailyTotals.isEmpty()) {
      syncStateRepository.upsertSyncState(userId, type, now);
    }

    return new SyncBatchResponse(
        inserted,
        updated,
        skippedStale,
        deleted,
        deletedUnknown,
        rejected,
        List.copyOf(affectedDates),
        List.copyOf(supersededDailyTotals));
  }

  private static void addDateRange(Set<LocalDate> dates, LocalDate start, LocalDate end) {
    if (end.isBefore(start)) {
      dates.add(start);
      dates.add(end);
      return;
    }
    for (LocalDate d = start; !d.isAfter(end); d = d.plusDays(1)) {
      dates.add(d);
    }
  }

  private void validateBatchShape(
      HealthRecordType type, List<UpsertItem> upserts, List<DailyTotalItem> dailyTotals) {
    if (!dailyTotals.isEmpty() && HealthMetric.deviceTotalMetricFor(type) == null) {
      throw new IllegalArgumentException(
          "dailyTotals are only supported for STEPS, DISTANCE, ACTIVE_CALORIES, SLEEP_SESSION");
    }
    for (UpsertItem item : upserts) {
      if (containsNul(item.id()) || containsNul(item.dataOrigin()) || containsNul(item.title())) {
        throw new IllegalArgumentException("NUL character is not allowed");
      }
      if (item.samples() != null && !item.samples().isEmpty() && type != HealthRecordType.HEART_RATE) {
        throw new IllegalArgumentException("samples are only allowed for HEART_RATE");
      }
      if (item.stages() != null && !item.stages().isEmpty() && type != HealthRecordType.SLEEP_SESSION) {
        throw new IllegalArgumentException("stages are only allowed for SLEEP_SESSION");
      }
    }
  }

  private static boolean containsNul(String s) {
    return s != null && s.indexOf('\0') >= 0;
  }

  private void validateBatchCaps(
      List<UpsertItem> upserts,
      List<String> deletions,
      List<DailyTotalItem> dailyTotals,
      List<StaleItem> staleClaims) {
    for (String id : deletions) {
      if (containsNul(id)) {
        throw new IllegalArgumentException("NUL character is not allowed");
      }
    }
    for (StaleItem claim : staleClaims) {
      if (containsNul(claim.id())) {
        throw new IllegalArgumentException("NUL character is not allowed");
      }
    }
    int totalItems = upserts.size() + deletions.size() + dailyTotals.size() + staleClaims.size();
    int maxItems = healthProperties.sync().maxItemsPerBatch();
    if (totalItems > maxItems) {
      throw new BatchTooLargeException(
          "Batch item count " + totalItems + " exceeds limit " + maxItems);
    }

    int totalSamples =
        upserts.stream().mapToInt(u -> u.samples() == null ? 0 : u.samples().size()).sum();
    int maxSamples = healthProperties.sync().maxSamplesPerBatch();
    if (totalSamples > maxSamples) {
      throw new BatchTooLargeException(
          "Batch sample count " + totalSamples + " exceeds limit " + maxSamples);
    }
  }

  private String validateItem(HealthRecordType type, UpsertItem item, Instant maxAllowedStart) {
    if (isOutsidePgTimestamptz(item.start())
        || isOutsidePgTimestamptz(item.end())
        || isOutsidePgTimestamptz(item.lastModified())) {
      return "timestamp out of range";
    }
    if (item.end().isBefore(item.start())) {
      return "end before start";
    }
    if (item.start().isAfter(maxAllowedStart)) {
      return "start exceeds max future skew";
    }
    if (isInvalidOffset(item.startOffsetSec()) || isInvalidOffset(item.endOffsetSec())) {
      return "offset out of range";
    }

    return switch (type) {
      case STEPS, DISTANCE, ACTIVE_CALORIES -> validateNonNegative(item.value());
      case RESTING_HEART_RATE -> validateRange(item.value(), HR_MIN, HR_MAX, "bpm out of range");
      case OXYGEN_SATURATION -> validateRange(item.value(), SPO2_MIN, SPO2_MAX, "SpO2 out of range");
      case RESPIRATORY_RATE ->
          validateRange(item.value(), RR_MIN, RR_MAX, "respiratory rate out of range");
      case BLOOD_PRESSURE -> validateBloodPressure(item.value(), item.value2());
      case BODY_TEMPERATURE ->
          validateRange(item.value(), TEMP_MIN, TEMP_MAX, "temperature out of range");
      case HRV_RMSSD -> validateRange(item.value(), HRV_MIN, HRV_MAX, "HRV out of range");
      case HEART_RATE -> validateHeartRateSamples(item, maxAllowedStart);
      case SLEEP_SESSION -> validateSleepStages(item.stages());
      case EXERCISE_SESSION -> null;
      case MOVEMENT -> validateMovement(item);
    };
  }

  private static String validateMovement(UpsertItem item) {
    if (!item.end().isAfter(item.start())) {
      return "movement end must be after start";
    }
    return validateNonNegative(item.value());
  }

  private static boolean isOutsidePgTimestamptz(Instant instant) {
    return instant.isBefore(PG_TIMESTAMPTZ_MIN) || instant.isAfter(PG_TIMESTAMPTZ_MAX);
  }

  private static boolean isInvalidOffset(Integer offsetSec) {
    return offsetSec != null && (offsetSec < -MAX_OFFSET_SEC || offsetSec > MAX_OFFSET_SEC);
  }

  private static String validateNonNegative(BigDecimal value) {
    if (value == null) {
      return "value is required";
    }
    return value.compareTo(BigDecimal.ZERO) < 0 ? "negative value" : null;
  }

  private static String validateRange(
      BigDecimal value, BigDecimal min, BigDecimal max, String reason) {
    if (value == null) {
      return "value is required";
    }
    if (value.compareTo(min) < 0 || value.compareTo(max) > 0) {
      return reason;
    }
    return null;
  }

  private static String validateBloodPressure(BigDecimal systolic, BigDecimal diastolic) {
    String sysErr = validateRange(systolic, SYSTOLIC_MIN, SYSTOLIC_MAX, "systolic out of range");
    if (sysErr != null) {
      return sysErr;
    }
    return validateRange(diastolic, DIASTOLIC_MIN, DIASTOLIC_MAX, "diastolic out of range");
  }

  private static String validateHeartRateSamples(UpsertItem item, Instant maxAllowedStart) {
    List<SampleItem> samples = item.samples();
    if (samples == null) {
      return null;
    }
    for (SampleItem sample : samples) {
      if (isOutsidePgTimestamptz(sample.t())) {
        return "timestamp out of range";
      }
      if (sample.t().isBefore(item.start()) || sample.t().isAfter(item.end())) {
        return "sample time outside record window";
      }
      if (sample.t().isAfter(maxAllowedStart)) {
        return "sample time exceeds max future skew";
      }
      int bpm = sample.bpm();
      if (bpm < 20 || bpm > 300) {
        return "bpm out of range";
      }
    }
    return null;
  }

  private static String validateSleepStages(List<StageItem> stages) {
    if (stages == null) {
      return null;
    }
    for (StageItem stage : stages) {
      if (isOutsidePgTimestamptz(stage.start()) || isOutsidePgTimestamptz(stage.end())) {
        return "timestamp out of range";
      }
      if (stage.end().isBefore(stage.start())) {
        return "sleep stage end before start";
      }
    }
    return null;
  }

  private void replaceHeartRateSamples(
      UUID userId,
      List<UpsertItem> validItems,
      Map<String, ExistingRecord> existingById,
      Map<String, UpsertOutcome> outcomeById) {
    List<EnvelopeRange> toDelete = new ArrayList<>();
    List<Long> fallbackDeletePks = new ArrayList<>();
    List<SampleRow> toInsert = new ArrayList<>();

    for (UpsertItem item : validItems) {
      UpsertOutcome outcome = outcomeById.get(item.id());
      if (outcome == null) {
        continue;
      }
      if (!outcome.inserted()) {
        ExistingRecord prev = existingById.get(item.id());
        if (prev != null) {
          Instant minStart =
              prev.startTime().isBefore(item.start()) ? prev.startTime() : item.start();
          Instant maxEnd = prev.endTime().isAfter(item.end()) ? prev.endTime() : item.end();
          toDelete.add(new EnvelopeRange(outcome.id(), minStart, maxEnd));
        } else {
          fallbackDeletePks.add(outcome.id());
        }
      }
      if (item.samples() != null) {
        for (SampleItem s : item.samples()) {
          toInsert.add(new SampleRow(s.t(), outcome.id(), s.bpm().shortValue()));
        }
      }
    }

    heartRateSampleRepository.deleteSamplesForEnvelopes(userId, toDelete);
    heartRateSampleRepository.deleteAllSamplesForRecords(userId, fallbackDeletePks);
    heartRateSampleRepository.insertSamples(userId, toInsert);
  }

  private void replaceSleepStages(
      List<UpsertItem> validItems, Map<String, UpsertOutcome> outcomeById) {
    List<Long> updatedRecordPks = new ArrayList<>();
    List<SleepStageRow> toInsert = new ArrayList<>();

    for (UpsertItem item : validItems) {
      UpsertOutcome outcome = outcomeById.get(item.id());
      if (outcome == null) {
        continue;
      }
      if (!outcome.inserted()) {
        updatedRecordPks.add(outcome.id());
      }
      if (item.stages() != null) {
        for (StageItem stage : item.stages()) {
          toInsert.add(
              new SleepStageRow(outcome.id(), stage.start(), stage.end(), stage.stage()));
        }
      }
    }

    hcRecordRepository.deleteSleepStages(updatedRecordPks);
    hcRecordRepository.insertSleepStages(toInsert);
  }
}
