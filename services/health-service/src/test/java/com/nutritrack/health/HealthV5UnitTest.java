package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;

import com.nutritrack.health.persistence.HealthV5Repository.ExerciseIntervalEntity;
import com.nutritrack.health.persistence.HealthV5Repository.MovementEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepSessionEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepStageEntity;
import com.nutritrack.health.persistence.HealthV5Repository.TimedValue;
import com.nutritrack.health.service.SleepNightCalculator;
import com.nutritrack.health.service.SleepNightCalculator.ComputedNight;
import com.nutritrack.health.service.SleepNightCalculator.MovementSeries;
import com.nutritrack.health.service.SleepNightCalculator.StageSegment;
import com.nutritrack.health.service.SleepNightCalculator.VitalSeries;
import com.nutritrack.health.service.StressCalculator;
import com.nutritrack.health.service.StressCalculator.BaselineResult;
import com.nutritrack.health.service.StressCalculator.StressWindow;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class HealthV5UnitTest {

  @ParameterizedTest
  @CsvSource({
    "60, 50, 35",
    "52, 64, 18",
    "50, 80, 12",
    "66, 45, 48",
    "72, 48, 52",
    "78, 38, 70",
    "84, 30, 84",
    "95, 22, 90"
  })
  void stressRuleMatchesAllSpecTestVectors(double hr, double rmssd, int expectedScore) {
    double s = StressCalculator.rawScore(hr, rmssd, 60.0, 8.0, Math.log(50.0), 0.30);
    assertThat(StressCalculator.roundHalfUp(s)).isEqualTo(expectedScore);
  }

  @Test
  void stressRuleAppliesStdDevFloorsWhenSdIsZero() {
    double s = StressCalculator.rawScore(62.0, 52.0, 60.0, 0.0, Math.log(50.0), 0.0);
    assertThat(StressCalculator.roundHalfUp(s)).isEqualTo(36);
  }

  @Test
  void stressExerciseExclusionAndSecondsAccounting() {
    Instant start = Instant.parse("2026-12-22T06:00:00Z");
    Instant end = Instant.parse("2026-12-22T07:00:00Z"); // 4 x 15m slots = 3600s
    // Exercise 06:00-06:10 + 15m cooldown (06:25) excludes slot 1 (06:00-06:15) and slot 2 (06:15-06:30).
    List<ExerciseIntervalEntity> exercises =
        List.of(
            new ExerciseIntervalEntity(
                1L,
                Instant.parse("2026-12-22T06:00:00Z"),
                Instant.parse("2026-12-22T06:10:00Z"),
                (short) 70,
                "Run",
                "com.example.watch"));
    List<TimedValue> hr =
        List.of(
            new TimedValue(Instant.parse("2026-12-22T06:05:00Z"), BigDecimal.valueOf(140)),
            new TimedValue(Instant.parse("2026-12-22T06:35:00Z"), BigDecimal.valueOf(60)));
    // Slot 3 (06:30-06:45) has HR+HRV; slot 4 (06:45-07:00) is unmeasured (no HR).
    List<TimedValue> hrv =
        List.of(new TimedValue(Instant.parse("2026-12-22T06:35:00Z"), BigDecimal.valueOf(50)));
    BaselineResult baseline = new BaselineResult(true, 5, 60.0, 8.0, Math.log(50.0), 0.30);

    StressWindow window =
        StressCalculator.computeWindow(start, end, "WAKE", true, null, hr, hrv, exercises, baseline);

    assertThat(window.status()).isEqualTo("OK");
    assertThat(window.excludedSec()).isEqualTo(1800L);
    assertThat(window.unmeasuredSec()).isEqualTo(900L);
    assertThat(window.levelSec().moderate()).isEqualTo(900L);
    assertThat(window.levelSec().low()).isEqualTo(0L);
    assertThat(window.levelSec().high()).isEqualTo(0L);
    assertThat(
            window.levelSec().low()
                + window.levelSec().moderate()
                + window.levelSec().high()
                + window.unmeasuredSec()
                + window.excludedSec())
        .isEqualTo(3600L);
    assertThat(window.latest().score()).isEqualTo(35);
    assertThat(window.latest().t()).isEqualTo(Instant.parse("2026-12-22T06:35:00Z"));
  }

  @Test
  void stressDuringSleepCountsOnlyAsleepSeconds() {
    Instant start = Instant.parse("2026-12-22T00:00:00Z");
    Instant end = Instant.parse("2026-12-22T00:30:00Z");
    // First 10m awake, next 20m light sleep (1200s asleep total).
    List<StageSegment> stages =
        List.of(
            new StageSegment(start, Instant.parse("2026-12-22T00:10:00Z"), "AWAKE"),
            new StageSegment(Instant.parse("2026-12-22T00:10:00Z"), end, "LIGHT"));
    List<TimedValue> hr =
        List.of(
            new TimedValue(Instant.parse("2026-12-22T00:05:00Z"), BigDecimal.valueOf(52)),
            new TimedValue(Instant.parse("2026-12-22T00:20:00Z"), BigDecimal.valueOf(52)));
    List<TimedValue> hrv =
        List.of(new TimedValue(Instant.parse("2026-12-22T00:15:00Z"), BigDecimal.valueOf(64)));
    BaselineResult baseline = new BaselineResult(true, 4, 60.0, 8.0, Math.log(50.0), 0.30);

    StressWindow window =
        StressCalculator.computeWindow(start, end, "SLEEP", false, stages, hr, hrv, List.of(), baseline);

    assertThat(window.status()).isEqualTo("OK");
    assertThat(window.latest()).isNull();
    assertThat(window.average()).isEqualTo(18);
    assertThat(window.levelSec().low()).isEqualTo(1200L);
    assertThat(window.unmeasuredSec()).isEqualTo(0L);
    assertThat(window.excludedSec()).isEqualTo(0L);
  }

  @Test
  void stressReturnsNoOverlapWhenAllValidSlotsExcluded() {
    Instant start = Instant.parse("2026-12-22T06:00:00Z");
    Instant end = Instant.parse("2026-12-22T06:30:00Z");
    List<ExerciseIntervalEntity> exercises =
        List.of(
            new ExerciseIntervalEntity(
                1L, start, end, (short) 70, "Run", "com.example.watch"));
    List<TimedValue> hr =
        List.of(new TimedValue(Instant.parse("2026-12-22T06:10:00Z"), BigDecimal.valueOf(150)));
    List<TimedValue> hrv =
        List.of(new TimedValue(Instant.parse("2026-12-22T06:10:00Z"), BigDecimal.valueOf(40)));
    BaselineResult baseline = new BaselineResult(true, 4, 60.0, 8.0, Math.log(50.0), 0.30);

    StressWindow window =
        StressCalculator.computeWindow(start, end, "WAKE", true, null, hr, hrv, exercises, baseline);

    assertThat(window.status()).isEqualTo("NO_OVERLAP");
    assertThat(window.average()).isNull();
    assertThat(window.slots()).isEmpty();
  }

  @Test
  void stressIgnoresZeroOrNegativeHrvReadings() {
    Instant start = Instant.parse("2026-12-22T06:00:00Z");
    Instant end = Instant.parse("2026-12-22T06:30:00Z");
    List<TimedValue> hr =
        List.of(new TimedValue(Instant.parse("2026-12-22T06:10:00Z"), BigDecimal.valueOf(60)));
    List<TimedValue> hrv =
        List.of(new TimedValue(Instant.parse("2026-12-22T06:10:00Z"), BigDecimal.ZERO));
    BaselineResult baseline = new BaselineResult(true, 4, 60.0, 8.0, Math.log(50.0), 0.30);

    StressWindow window =
        StressCalculator.computeWindow(start, end, "WAKE", true, null, hr, hrv, List.of(), baseline);

    assertThat(window.status()).isEqualTo("NO_HRV");
  }

  @Test
  void stagesWithOverlapHoleAndUnknownCodeTileWindowExactly() {
    Instant start = Instant.parse("2026-12-22T00:00:00Z");
    Instant end = Instant.parse("2026-12-22T01:00:00Z"); // 3600s
    SleepSessionEntity session =
        new SleepSessionEntity(1L, start, end, LocalDate.of(2026, 12, 22), 0, 0, "com.example.ring");
    List<SleepStageEntity> stages =
        List.of(
            // Starts before night -> clipped.
            new SleepStageEntity(1L, Instant.parse("2026-12-21T23:50:00Z"), Instant.parse("2026-12-22T00:15:00Z"), (short) 4),
            // Overlaps previous 00:10-00:15 -> trimmed to 00:15-00:25.
            new SleepStageEntity(1L, Instant.parse("2026-12-22T00:10:00Z"), Instant.parse("2026-12-22T00:25:00Z"), (short) 5),
            // Hole 00:25-00:35 -> filled with UNKNOWN.
            // Unknown code 99 -> UNKNOWN 00:35-00:45 (merges with hole).
            new SleepStageEntity(1L, Instant.parse("2026-12-22T00:35:00Z"), Instant.parse("2026-12-22T00:45:00Z"), (short) 99),
            // Stage 3 (out of bed) -> AWAKE 00:45-00:50.
            new SleepStageEntity(1L, Instant.parse("2026-12-22T00:45:00Z"), Instant.parse("2026-12-22T00:50:00Z"), (short) 3),
            // Stage 2 -> ASLEEP_UNSPECIFIED 00:50-01:00.
            new SleepStageEntity(1L, Instant.parse("2026-12-22T00:50:00Z"), Instant.parse("2026-12-22T01:10:00Z"), (short) 2));

    ComputedNight night = SleepNightCalculator.selectNight(List.of(session), Map.of(1L, stages));
    assertThat(night.summary().inBedSec()).isEqualTo(3600L);
    assertThat(night.summary().stageSec().light()).isEqualTo(900L);
    assertThat(night.summary().stageSec().deep()).isEqualTo(600L);
    assertThat(night.summary().stageSec().unknown()).isEqualTo(1200L);
    assertThat(night.summary().stageSec().awake()).isEqualTo(300L);
    assertThat(night.summary().stageSec().asleepUnspecified()).isEqualTo(600L);
    assertThat(night.summary().asleepSec()).isEqualTo(2100L);
    assertThat(night.summary().asleepBasis()).isEqualTo("STAGES");
    assertThat(
            night.summary().stageSec().awake()
                + night.summary().stageSec().rem()
                + night.summary().stageSec().light()
                + night.summary().stageSec().deep()
                + night.summary().stageSec().asleepUnspecified()
                + night.summary().stageSec().unknown())
        .isEqualTo(3600L);
    // Hole + unknown code merged into one UNKNOWN segment.
    assertThat(night.stages()).hasSize(5);
  }

  @Test
  void dstClockChangeUsesElapsedDurationNotClockDifference() {
    // Europe/Amsterdam clocks fall back on 2026-10-25 at 03:00 CEST -> 02:00 CET.
    ZoneId zone = ZoneId.of("Europe/Amsterdam");
    Instant start = LocalDate.of(2026, 10, 25).atTime(1, 0).atZone(zone).toInstant(); // 23:00Z
    Instant end = LocalDate.of(2026, 10, 25).atTime(4, 0).atZone(zone).toInstant(); // 03:00Z (4h elapsed!)
    SleepSessionEntity session =
        new SleepSessionEntity(1L, start, end, LocalDate.of(2026, 10, 25), 7200, 3600, "com.example.ring");

    ComputedNight night = SleepNightCalculator.selectNight(List.of(session), Map.of());
    assertThat(night.summary().inBedSec()).isEqualTo(4 * 3600L);
    assertThat(night.summary().asleepSec()).isEqualTo(4 * 3600L);
    assertThat(night.summary().asleepBasis()).isEqualTo("SESSION");
    assertThat(night.summary().startOffsetSec()).isEqualTo(7200);
    assertThat(night.summary().endOffsetSec()).isEqualTo(3600);
  }

  @Test
  void vitalSeriesDedupesAveragesBeforeThinningTo30sBins() {
    Instant start = Instant.parse("2026-12-22T00:00:00Z");
    List<TimedValue> raw =
        new ArrayList<>(
            List.of(
                // Two readings at t=0 -> averaged to 60.
                new TimedValue(start, BigDecimal.valueOf(50)),
                new TimedValue(start, BigDecimal.valueOf(70)),
                // Reading at t=15s -> same 30s bin as t=0, included in stats, thinned from output.
                new TimedValue(start.plusSeconds(15), BigDecimal.valueOf(90)),
                // Reading at t=30s -> next 30s bin, kept in output.
                new TimedValue(start.plusSeconds(30), BigDecimal.valueOf(60))));

    VitalSeries series = SleepNightCalculator.computeVitalSeries("HEART_RATE", "bpm", start, raw);
    assertThat(series.count()).isEqualTo(3); // deduped count
    assertThat(series.avg()).isEqualByComparingTo("70.00"); // (60 + 90 + 60) / 3
    assertThat(series.min()).isEqualByComparingTo("60");
    assertThat(series.max()).isEqualByComparingTo("90");
    assertThat(series.samples()).hasSize(2);
    assertThat(series.samples().get(0).t()).isEqualTo(start);
    assertThat(series.samples().get(0).v()).isEqualByComparingTo("60");
    assertThat(series.samples().get(1).t()).isEqualTo(start.plusSeconds(30));
  }

  @Test
  void movementRecordsClipToNightWindow() {
    Instant start = Instant.parse("2026-12-22T00:00:00Z");
    Instant end = Instant.parse("2026-12-22T01:00:00Z");
    List<MovementEntity> records =
        List.of(
            new MovementEntity(start.minusSeconds(300), start.plusSeconds(300), BigDecimal.valueOf(22)),
            new MovementEntity(end.minusSeconds(300), end.plusSeconds(300), BigDecimal.valueOf(88)));

    MovementSeries clipped = SleepNightCalculator.clipMovement(start, end, records);
    assertThat(clipped).isNotNull();
    assertThat(clipped.points()).hasSize(2);
    assertThat(clipped.points().get(0).start()).isEqualTo(start);
    assertThat(clipped.points().get(1).end()).isEqualTo(end);
  }

  @Test
  void stressBaselineHandlesDense14DaySeriesInLinearTime() {
    ZoneId zone = ZoneId.of("UTC");
    Instant baselineStart = LocalDate.of(2026, 12, 8).atStartOfDay(zone).toInstant();
    Instant baselineEnd = LocalDate.of(2026, 12, 22).atStartOfDay(zone).toInstant(); // 14 days = 1344 slots
    // 1 HR sample per minute across 14 days = 20,160 samples; 1 HRV reading every 30 min = 672 readings.
    List<TimedValue> hr = new ArrayList<>(14 * 1440);
    for (int m = 0; m < 14 * 1440; m++) {
      hr.add(new TimedValue(baselineStart.plusSeconds(m * 60L), BigDecimal.valueOf(60 + (m % 5) - 2)));
    }
    List<TimedValue> hrv = new ArrayList<>(14 * 48);
    for (int s = 0; s < 14 * 48; s++) {
      hrv.add(new TimedValue(baselineStart.plusSeconds(s * 1800L + 60), BigDecimal.valueOf(50)));
    }

    BaselineResult baseline =
        StressCalculator.computeBaseline(baselineStart, baselineEnd, zone, hr, hrv, List.of());

    assertThat(baseline.ready()).isTrue();
    assertThat(baseline.qualifyingDays()).isEqualTo(14);
    assertThat(baseline.muHR()).isEqualTo(60.0);
    assertThat(baseline.muH()).isCloseTo(Math.log(50.0), org.assertj.core.data.Offset.offset(1e-12));
  }
}
