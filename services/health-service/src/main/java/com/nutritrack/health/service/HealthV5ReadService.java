package com.nutritrack.health.service;

import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HealthV5Repository;
import com.nutritrack.health.persistence.HealthV5Repository.ActiveCalorieEntity;
import com.nutritrack.health.persistence.HealthV5Repository.ExerciseIntervalEntity;
import com.nutritrack.health.persistence.HealthV5Repository.LatestScalar;
import com.nutritrack.health.persistence.HealthV5Repository.MovementEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepSessionEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepStageEntity;
import com.nutritrack.health.persistence.HealthV5Repository.TimedValue;
import com.nutritrack.health.service.SleepNightCalculator.ComputedNight;
import com.nutritrack.health.service.SleepNightCalculator.MovementSeries;
import com.nutritrack.health.service.SleepNightCalculator.NightSummary;
import com.nutritrack.health.service.SleepNightCalculator.StageSegment;
import com.nutritrack.health.service.SleepNightCalculator.VitalSeries;
import com.nutritrack.health.service.SleepNightCalculator.VitalStats;
import com.nutritrack.health.service.StressCalculator.BaselineResult;
import com.nutritrack.health.service.StressCalculator.StressResponse;
import com.nutritrack.health.service.StressCalculator.StressWindow;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HealthV5ReadService {

  private static final long MAX_SLEEP_NIGHTS_DAYS = 92;
  private static final int MIN_OVERVIEW_DAYS = 1;
  private static final int MAX_OVERVIEW_DAYS = 31;
  private static final Duration MAX_ACTIVITY_WINDOW = Duration.ofHours(24);

  private static final List<VitalSpec> VITAL_SPECS =
      List.of(
          new VitalSpec(HealthRecordType.HEART_RATE, "bpm"),
          new VitalSpec(HealthRecordType.OXYGEN_SATURATION, "%"),
          new VitalSpec(HealthRecordType.HRV_RMSSD, "ms"),
          new VitalSpec(HealthRecordType.RESPIRATORY_RATE, "breaths/min"),
          new VitalSpec(HealthRecordType.BODY_TEMPERATURE, "°C"));

  private final HealthV5Repository repository;
  private final Clock clock;

  public HealthV5ReadService(HealthV5Repository repository, Clock clock) {
    this.repository = repository;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public List<SleepNightSummaryItem> getSleepNights(UUID userId, LocalDate from, LocalDate to) {
    validateDateRange(from, to, MAX_SLEEP_NIGHTS_DAYS);
    Map<LocalDate, ComputedNight> nightsByDate = computeNightsForRange(userId, from, to);

    List<SleepNightSummaryItem> result = new ArrayList<>();
    for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
      ComputedNight computed = nightsByDate.get(d);
      result.add(new SleepNightSummaryItem(d, computed != null ? computed.summary() : null));
    }
    return result;
  }

  @Transactional(readOnly = true)
  public SleepNightDetailResponse getSleepNightDetail(UUID userId, LocalDate wakeDate) {
    if (wakeDate == null) {
      throw new IllegalArgumentException("wakeDate is required");
    }
    ComputedNight computed = computeNightsForRange(userId, wakeDate, wakeDate).get(wakeDate);
    if (computed == null) {
      return new SleepNightDetailResponse(wakeDate, null, List.of(), List.of(), null);
    }

    NightSummary night = computed.summary();
    List<VitalSeries> vitals = new ArrayList<>(VITAL_SPECS.size());
    for (VitalSpec spec : VITAL_SPECS) {
      List<TimedValue> raw = fetchRawSamples(userId, spec.type(), night.start(), night.end(), true);
      vitals.add(
          SleepNightCalculator.computeVitalSeries(spec.type().name(), spec.unit(), night.start(), raw));
    }

    List<MovementEntity> movementRecords =
        repository.findMovementRecordsOverlapping(userId, night.start(), night.end());
    MovementSeries movement =
        SleepNightCalculator.clipMovement(night.start(), night.end(), movementRecords);

    return new SleepNightDetailResponse(
        wakeDate, night, computed.stages(), vitals, movement);
  }

  @Transactional(readOnly = true)
  public VitalsOverviewResponse getVitalsOverview(
      UUID userId, LocalDate date, String zone, int days) {
    if (date == null) {
      throw new IllegalArgumentException("date is required");
    }
    ZoneId zoneId = LocalDateAttribution.resolveZone(zone);
    if (days < MIN_OVERVIEW_DAYS || days > MAX_OVERVIEW_DAYS) {
      throw new IllegalArgumentException(
          "days must be between " + MIN_OVERVIEW_DAYS + " and " + MAX_OVERVIEW_DAYS);
    }

    LocalDate from = date.minusDays(days - 1L);
    Instant endOfDateExclusive = date.plusDays(1).atStartOfDay(zoneId).toInstant();

    Map<LocalDate, ComputedNight> nightsByDate = computeNightsForRange(userId, from, date);

    // Compute a single fetch interval covering all mornings and sleep windows in [from, date].
    Instant fetchStart = from.atStartOfDay(zoneId).toInstant();
    Instant fetchEnd = endOfDateExclusive;
    for (ComputedNight n : nightsByDate.values()) {
      if (n.summary().start().isBefore(fetchStart)) {
        fetchStart = n.summary().start();
      }
      if (n.summary().end().isAfter(fetchEnd)) {
        fetchEnd = n.summary().end();
      }
    }

    LatestReading restingHr =
        repository
            .findLatestScalarRecordBefore(
                userId, HealthRecordType.RESTING_HEART_RATE, endOfDateExclusive)
            .map(l -> new LatestReading(l.t(), l.v(), l.dataOrigin()))
            .orElse(null);

    List<OverviewMetric> metrics = new ArrayList<>(VITAL_SPECS.size());
    for (VitalSpec spec : VITAL_SPECS) {
      LatestReading latest = fetchLatestBefore(userId, spec.type(), endOfDateExclusive);
      List<TimedValue> rangeSamples =
          fetchRawSamples(userId, spec.type(), fetchStart, fetchEnd, true);

      List<OverviewDay> dayPoints = new ArrayList<>(days);
      for (LocalDate d = from; !d.isAfter(date); d = d.plusDays(1)) {
        ComputedNight computed = nightsByDate.get(d);
        Instant morningStart =
            computed != null
                ? computed.summary().end()
                : d.atTime(4, 0).atZone(zoneId).toInstant();
        Instant noonLocal = d.atTime(12, 0).atZone(zoneId).toInstant();

        MorningReading morning = null;
        if (morningStart.isBefore(noonLocal)) {
          TimedValue last = findLastInHalfOpen(rangeSamples, morningStart, noonLocal);
          if (last != null) {
            morning = new MorningReading(last.t(), last.v());
          }
        }

        VitalStats sleepStats = null;
        if (computed != null) {
          List<TimedValue> nightSamples =
              filterInclusive(rangeSamples, computed.summary().start(), computed.summary().end());
          sleepStats = SleepNightCalculator.computeVitalStats(nightSamples);
        }

        dayPoints.add(new OverviewDay(d, morning, sleepStats));
      }

      metrics.add(new OverviewMetric(spec.type().name(), spec.unit(), latest, dayPoints));
    }

    return new VitalsOverviewResponse(date, restingHr, metrics);
  }

  @Transactional(readOnly = true)
  public StressResponse getStress(UUID userId, LocalDate date, String zone) {
    if (date == null) {
      throw new IllegalArgumentException("date is required");
    }
    ZoneId zoneId = LocalDateAttribution.resolveZone(zone);
    Instant now = clock.instant();
    Instant startOfDate = date.atStartOfDay(zoneId).toInstant();
    Instant endOfDate = date.plusDays(1).atStartOfDay(zoneId).toInstant();

    // Fetch night for date and date+1 (to cap awake window at next night start).
    Map<LocalDate, ComputedNight> nights = computeNightsForRange(userId, date, date.plusDays(1));
    ComputedNight night = nights.get(date);
    ComputedNight nextNight = nights.get(date.plusDays(1));

    // Baseline window: 14 days strictly before startOfDate (today never contributes).
    Instant baselineStart =
        date.minusDays(StressCalculator.BASELINE_WINDOW_DAYS).atStartOfDay(zoneId).toInstant();
    Instant baselineEnd = startOfDate;

    List<TimedValue> baselineHr =
        repository.findHeartRateSamplesHalfOpen(userId, baselineStart, baselineEnd);
    List<TimedValue> baselineHrv =
        repository.findScalarRecordsInRange(
            userId, HealthRecordType.HRV_RMSSD, baselineStart, baselineEnd, false);
    List<ExerciseIntervalEntity> baselineExercises =
        repository.findExerciseSessionsOverlapping(
            userId, baselineStart.minus(StressCalculator.EXERCISE_COOLDOWN), baselineEnd);

    BaselineResult baseline =
        StressCalculator.computeBaseline(
            baselineStart, baselineEnd, zoneId, baselineHr, baselineHrv, baselineExercises);

    // During sleep window.
    StressWindow duringSleep;
    if (night == null) {
      duringSleep = StressCalculator.noNightWindow();
    } else {
      Instant sStart = night.summary().start();
      Instant sEnd = night.summary().end();
      List<TimedValue> sHr = repository.findHeartRateSamplesInclusive(userId, sStart, sEnd);
      List<TimedValue> sHrv =
          repository.findScalarRecordsInRange(
              userId,
              HealthRecordType.HRV_RMSSD,
              sStart.minus(StressCalculator.HRV_FALLBACK_MAX_DISTANCE),
              sEnd.plus(StressCalculator.HRV_FALLBACK_MAX_DISTANCE),
              true);
      List<ExerciseIntervalEntity> sEx =
          repository.findExerciseSessionsOverlapping(
              userId, sStart.minus(StressCalculator.EXERCISE_COOLDOWN), sEnd);
      List<StageSegment> asleepFilter =
          "STAGES".equals(night.summary().asleepBasis()) ? night.stages() : null;
      duringSleep =
          StressCalculator.computeWindow(
              sStart, sEnd, "SLEEP", false, asleepFilter, sHr, sHrv, sEx, baseline);
    }

    // Awake window.
    Instant awakeStart = night != null ? night.summary().end() : startOfDate;
    String startBasis = night != null ? "WAKE" : "DAY_START";
    Instant awakeEnd = now.isBefore(endOfDate) ? now : endOfDate;
    if (nextNight != null && nextNight.summary().start().isBefore(awakeEnd)) {
      awakeEnd = nextNight.summary().start();
    }

    List<TimedValue> aHr = List.of();
    List<TimedValue> aHrv = List.of();
    List<ExerciseIntervalEntity> aEx = List.of();
    if (awakeEnd.isAfter(awakeStart)) {
      aHr = repository.findHeartRateSamplesInclusive(userId, awakeStart, awakeEnd);
      aHrv =
          repository.findScalarRecordsInRange(
              userId,
              HealthRecordType.HRV_RMSSD,
              awakeStart.minus(StressCalculator.HRV_FALLBACK_MAX_DISTANCE),
              awakeEnd.plus(StressCalculator.HRV_FALLBACK_MAX_DISTANCE),
              true);
      aEx =
          repository.findExerciseSessionsOverlapping(
              userId, awakeStart.minus(StressCalculator.EXERCISE_COOLDOWN), awakeEnd);
    }
    StressWindow awake =
        StressCalculator.computeWindow(
            awakeStart, awakeEnd, startBasis, true, null, aHr, aHrv, aEx, baseline);

    return new StressResponse(date, StressCalculator.METHOD, StressCalculator.BANDS, awake, duringSleep);
  }

  @Transactional(readOnly = true)
  public ActivityWindowResponse getActivityWindow(UUID userId, Instant from, Instant to) {
    if (from == null || to == null) {
      throw new IllegalArgumentException("from and to instants are required");
    }
    if (!from.isBefore(to)) {
      throw new IllegalArgumentException("from must be before to");
    }
    if (Duration.between(from, to).compareTo(MAX_ACTIVITY_WINDOW) > 0) {
      throw new IllegalArgumentException("Activity window must not exceed 24 hours");
    }

    List<TimedValue> hrSamples = repository.findHeartRateSamplesHalfOpen(userId, from, to);
    HeartRateWindowStats heartRate = null;
    if (!hrSamples.isEmpty()) {
      BigDecimal sum = BigDecimal.ZERO;
      int min = Integer.MAX_VALUE;
      int max = Integer.MIN_VALUE;
      for (TimedValue s : hrSamples) {
        int bpm = s.v().intValue();
        sum = sum.add(s.v());
        if (bpm < min) {
          min = bpm;
        }
        if (bpm > max) {
          max = bpm;
        }
      }
      BigDecimal avg = sum.divide(BigDecimal.valueOf(hrSamples.size()), 2, RoundingMode.HALF_UP);
      heartRate = new HeartRateWindowStats(avg, min, max, hrSamples.size());
    }

    List<ActiveCalorieEntity> calories = repository.findActiveCaloriesOverlapping(userId, from, to);
    BigDecimal activeKcal = computeProratedHighestOrigin(calories, from, to);

    List<ExerciseIntervalEntity> exercises =
        repository.findExerciseSessionsOverlapping(userId, from, to);

    return new ActivityWindowResponse(from, to, heartRate, activeKcal, exercises);
  }

  private static BigDecimal computeProratedHighestOrigin(
      List<ActiveCalorieEntity> records, Instant from, Instant to) {
    if (records.isEmpty()) {
      return null;
    }
    Map<String, BigDecimal> byOrigin = new HashMap<>();
    for (ActiveCalorieEntity r : records) {
      BigDecimal contribution;
      if (r.startTime().equals(r.endTime())) {
        if (!r.startTime().isBefore(from) && r.startTime().isBefore(to)) {
          contribution = r.value();
        } else {
          continue;
        }
      } else {
        Instant ovStart = r.startTime().isBefore(from) ? from : r.startTime();
        Instant ovEnd = r.endTime().isAfter(to) ? to : r.endTime();
        if (!ovEnd.isAfter(ovStart)) {
          continue;
        }
        BigDecimal overlapNanos = BigDecimal.valueOf(Duration.between(ovStart, ovEnd).toNanos());
        BigDecimal recordNanos =
            BigDecimal.valueOf(Duration.between(r.startTime(), r.endTime()).toNanos());
        contribution =
            r.value().multiply(overlapNanos).divide(recordNanos, 8, RoundingMode.HALF_UP);
      }
      byOrigin.merge(r.dataOrigin(), contribution, BigDecimal::add);
    }

    if (byOrigin.isEmpty()) {
      return null;
    }
    BigDecimal max = null;
    for (BigDecimal total : byOrigin.values()) {
      if (max == null || total.compareTo(max) > 0) {
        max = total;
      }
    }
    return max.setScale(2, RoundingMode.HALF_UP);
  }

  private Map<LocalDate, ComputedNight> computeNightsForRange(
      UUID userId, LocalDate from, LocalDate to) {
    List<SleepSessionEntity> sessions =
        repository.findSleepSessionsByLocalDateRange(userId, from, to);
    if (sessions.isEmpty()) {
      return Map.of();
    }

    List<Long> allIds = sessions.stream().map(SleepSessionEntity::id).toList();
    List<SleepStageEntity> allStages = repository.findSleepStagesByRecordIds(allIds);
    Map<Long, List<SleepStageEntity>> stagesByRecordId = new HashMap<>();
    for (SleepStageEntity stage : allStages) {
      stagesByRecordId.computeIfAbsent(stage.recordPk(), k -> new ArrayList<>()).add(stage);
    }

    Map<LocalDate, List<SleepSessionEntity>> sessionsByDate = new HashMap<>();
    for (SleepSessionEntity s : sessions) {
      sessionsByDate.computeIfAbsent(s.localDate(), k -> new ArrayList<>()).add(s);
    }

    Map<LocalDate, ComputedNight> nightsByDate = new HashMap<>();
    for (Map.Entry<LocalDate, List<SleepSessionEntity>> entry : sessionsByDate.entrySet()) {
      ComputedNight computed =
          SleepNightCalculator.selectNight(entry.getValue(), stagesByRecordId);
      if (computed != null) {
        nightsByDate.put(entry.getKey(), computed);
      }
    }
    return nightsByDate;
  }

  private List<TimedValue> fetchRawSamples(
      UUID userId, HealthRecordType type, Instant from, Instant to, boolean inclusiveEnd) {
    if (type == HealthRecordType.HEART_RATE) {
      return inclusiveEnd
          ? repository.findHeartRateSamplesInclusive(userId, from, to)
          : repository.findHeartRateSamplesHalfOpen(userId, from, to);
    }
    return repository.findScalarRecordsInRange(userId, type, from, to, inclusiveEnd);
  }

  private LatestReading fetchLatestBefore(
      UUID userId, HealthRecordType type, Instant beforeExclusive) {
    java.util.Optional<LatestScalar> opt =
        type == HealthRecordType.HEART_RATE
            ? repository.findLatestHeartRateSampleBefore(userId, beforeExclusive)
            : repository.findLatestScalarRecordBefore(userId, type, beforeExclusive);
    return opt.map(l -> new LatestReading(l.t(), l.v(), l.dataOrigin())).orElse(null);
  }

  private static TimedValue findLastInHalfOpen(
      List<TimedValue> sorted, Instant startInclusive, Instant endExclusive) {
    TimedValue last = null;
    for (TimedValue tv : sorted) {
      if (tv.t().isBefore(startInclusive)) {
        continue;
      }
      if (!tv.t().isBefore(endExclusive)) {
        break;
      }
      last = tv;
    }
    return last;
  }

  private static List<TimedValue> filterInclusive(
      List<TimedValue> sorted, Instant startInclusive, Instant endInclusive) {
    List<TimedValue> out = new ArrayList<>();
    for (TimedValue tv : sorted) {
      if (tv.t().isBefore(startInclusive)) {
        continue;
      }
      if (tv.t().isAfter(endInclusive)) {
        break;
      }
      out.add(tv);
    }
    return out;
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

  private record VitalSpec(HealthRecordType type, String unit) {}

  public record SleepNightSummaryItem(LocalDate wakeDate, NightSummary night) {}

  public record SleepNightDetailResponse(
      LocalDate wakeDate,
      NightSummary night,
      List<StageSegment> stages,
      List<VitalSeries> vitals,
      MovementSeries movement) {}

  public record VitalsOverviewResponse(
      LocalDate date, LatestReading restingHeartRate, List<OverviewMetric> metrics) {}

  public record LatestReading(Instant t, BigDecimal v, String dataOrigin) {}

  public record OverviewMetric(
      String metric, String unit, LatestReading latest, List<OverviewDay> days) {}

  public record OverviewDay(LocalDate date, MorningReading morning, VitalStats sleep) {}

  public record MorningReading(Instant t, BigDecimal v) {}

  public record ActivityWindowResponse(
      Instant from,
      Instant to,
      HeartRateWindowStats heartRate,
      BigDecimal activeKcal,
      List<ExerciseIntervalEntity> exerciseSessions) {}

  public record HeartRateWindowStats(BigDecimal avg, int min, int max, int count) {}
}
