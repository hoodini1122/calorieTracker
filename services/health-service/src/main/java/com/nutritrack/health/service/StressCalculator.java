package com.nutritrack.health.service;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.nutritrack.health.persistence.HealthV5Repository.ExerciseIntervalEntity;
import com.nutritrack.health.persistence.HealthV5Repository.TimedValue;
import com.nutritrack.health.service.SleepNightCalculator.SleepStageName;
import com.nutritrack.health.service.SleepNightCalculator.StageSegment;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Pure implementation of derived stress rule {@code hrv-hr-v1}. */
public final class StressCalculator {

  public static final String METHOD = "hrv-hr-v1";
  public static final int SLOT_SECONDS = 15 * 60;
  public static final Duration SLOT_DURATION = Duration.ofMinutes(15);
  public static final Duration HRV_FALLBACK_MAX_DISTANCE = Duration.ofMinutes(30);
  public static final Duration EXERCISE_COOLDOWN = Duration.ofMinutes(15);
  public static final int BASELINE_WINDOW_DAYS = 14;
  public static final int MIN_SLOTS_PER_BASELINE_DAY = 8;
  public static final int REQUIRED_BASELINE_DAYS = 3;

  public static final double HR_SD_FLOOR = 4.0;
  public static final double H_SD_FLOOR = 0.15;
  public static final double Z_CLAMP = 3.0;
  public static final double HR_WEIGHT = 0.4;
  public static final double H_WEIGHT = 0.6;
  public static final double LOGISTIC_OFFSET = 0.6;

  public static final StressBands BANDS =
      new StressBands(List.of(0, 33), List.of(34, 66), List.of(67, 100));

  private StressCalculator() {}

  public enum StressStatus {
    NO_NIGHT,
    NO_HRV,
    NO_HEART_RATE,
    CALIBRATING,
    NO_OVERLAP,
    OK
  }

  public static double rawScore(
      double hr, double rmssd, double muHR, double sdHR, double muH, double sdH) {
    double h = Math.log(rmssd);
    return rawScoreFromLogH(hr, h, muHR, sdHR, muH, sdH);
  }

  public static double rawScoreFromLogH(
      double hr, double h, double muHR, double sdHR, double muH, double sdH) {
    double zHR = clamp((hr - muHR) / Math.max(sdHR, HR_SD_FLOOR), -Z_CLAMP, Z_CLAMP);
    double zH = clamp((h - muH) / Math.max(sdH, H_SD_FLOOR), -Z_CLAMP, Z_CLAMP);
    double raw = HR_WEIGHT * zHR - H_WEIGHT * zH;
    return 100.0 / (1.0 + Math.exp(LOGISTIC_OFFSET - raw));
  }

  public static int roundHalfUp(double value) {
    return BigDecimal.valueOf(value).setScale(0, RoundingMode.HALF_UP).intValue();
  }

  private static double clamp(double value, double min, double max) {
    return Math.max(min, Math.min(max, value));
  }

  public static BaselineResult computeBaseline(
      Instant baselineStart,
      Instant baselineEnd,
      ZoneId zoneId,
      List<TimedValue> hrSamples,
      List<TimedValue> hrvReadings,
      List<ExerciseIntervalEntity> exercises) {
    List<Double> hrs = new ArrayList<>();
    List<Double> hs = new ArrayList<>();
    Map<LocalDate, Integer> validSlotsPerDay = new HashMap<>();

    List<TimedValue> sortedHr = ensureSorted(hrSamples);
    List<TimedValue> validHrv = filterValidAndSortedHrv(hrvReadings);
    SampleCursor hrCursor = new SampleCursor(sortedHr);
    SampleCursor hrvCursor = new SampleCursor(validHrv);
    int hrvFallbackIdx = 0;

    Instant slotStart = baselineStart;
    while (slotStart.isBefore(baselineEnd)) {
      Instant rawEnd = slotStart.plus(SLOT_DURATION);
      Instant slotEnd = rawEnd.isAfter(baselineEnd) ? baselineEnd : rawEnd;
      boolean isLast = !slotEnd.isBefore(baselineEnd);

      if (!overlapsExercise(slotStart, slotEnd, exercises)) {
        SlotHr hr = hrCursor.computeSlotHr(slotStart, slotEnd, isLast);
        HrvSlotResult hrv = hrvCursor.computeSlotH(slotStart, slotEnd, isLast, hrvFallbackIdx);
        hrvFallbackIdx = hrv.nextFallbackIdx();
        if (hr != null && hrv.h() != null) {
          hrs.add(hr.mean());
          hs.add(hrv.h());
          LocalDate day = slotStart.atZone(zoneId).toLocalDate();
          validSlotsPerDay.merge(day, 1, Integer::sum);
        }
      }
      slotStart = slotEnd;
    }

    int qualifyingDays = 0;
    for (int count : validSlotsPerDay.values()) {
      if (count >= MIN_SLOTS_PER_BASELINE_DAY) {
        qualifyingDays++;
      }
    }

    if (qualifyingDays < REQUIRED_BASELINE_DAYS || hrs.isEmpty()) {
      return new BaselineResult(false, qualifyingDays, 0, 0, 0, 0);
    }

    double muHR = mean(hrs);
    double sdHR = populationStdDev(hrs, muHR);
    double muH = mean(hs);
    double sdH = populationStdDev(hs, muH);
    return new BaselineResult(true, qualifyingDays, muHR, sdHR, muH, sdH);
  }

  public static StressWindow computeWindow(
      Instant windowStart,
      Instant windowEnd,
      String startBasis,
      boolean includeLatest,
      List<StageSegment> asleepStagesOrNull,
      List<TimedValue> hrSamples,
      List<TimedValue> hrvReadings,
      List<ExerciseIntervalEntity> exercises,
      BaselineResult baseline) {
    if (windowStart == null || windowEnd == null || !windowEnd.isAfter(windowStart)) {
      boolean hasHrv = false;
      boolean hasHr = false;
      return emptyWindow(
          hasHrv ? (hasHr ? StressStatus.NO_OVERLAP : StressStatus.NO_HEART_RATE) : StressStatus.NO_HRV,
          windowStart,
          windowEnd,
          startBasis,
          null,
          null);
    }

    boolean anyHrvUsable = false;
    boolean anyHrPresent = false;
    long lowSec = 0;
    long modSec = 0;
    long highSec = 0;
    long unmeasuredSec = 0;
    long excludedSec = 0;
    double weightedSum = 0.0;
    long scoredWeight = 0;
    Integer lowest = null;
    Integer highest = null;
    LatestStress latest = null;
    List<StressSlot> slots = new ArrayList<>();

    List<TimedValue> sortedHr = ensureSorted(hrSamples);
    List<TimedValue> validHrv = filterValidAndSortedHrv(hrvReadings);
    SampleCursor hrCursor = new SampleCursor(sortedHr);
    SampleCursor hrvCursor = new SampleCursor(validHrv);
    int hrvFallbackIdx = 0;

    Instant slotStart = windowStart;
    while (slotStart.isBefore(windowEnd)) {
      Instant rawEnd = slotStart.plus(SLOT_DURATION);
      Instant slotEnd = rawEnd.isAfter(windowEnd) ? windowEnd : rawEnd;
      boolean isLast = !slotEnd.isBefore(windowEnd);

      long countedSec =
          asleepStagesOrNull == null
              ? Math.max(0L, Duration.between(slotStart, slotEnd).getSeconds())
              : asleepOverlapSeconds(slotStart, slotEnd, asleepStagesOrNull);

      if (countedSec <= 0) {
        slotStart = slotEnd;
        continue;
      }

      SlotHr hr = hrCursor.computeSlotHr(slotStart, slotEnd, isLast);
      HrvSlotResult hrv = hrvCursor.computeSlotH(slotStart, slotEnd, isLast, hrvFallbackIdx);
      hrvFallbackIdx = hrv.nextFallbackIdx();
      Double h = hrv.h();
      if (hr != null) {
        anyHrPresent = true;
      }
      if (h != null) {
        anyHrvUsable = true;
      }

      if (overlapsExercise(slotStart, slotEnd, exercises)) {
        excludedSec += countedSec;
      } else if (hr == null || h == null) {
        unmeasuredSec += countedSec;
      } else if (baseline.ready()) {
        double s =
            rawScoreFromLogH(
                hr.mean(), h, baseline.muHR(), baseline.sdHR(), baseline.muH(), baseline.sdH());
        int score = roundHalfUp(s);
        if (score <= 33) {
          lowSec += countedSec;
        } else if (score <= 66) {
          modSec += countedSec;
        } else {
          highSec += countedSec;
        }
        weightedSum += s * countedSec;
        scoredWeight += countedSec;
        if (lowest == null || score < lowest) {
          lowest = score;
        }
        if (highest == null || score > highest) {
          highest = score;
        }
        slots.add(new StressSlot(slotStart, slotEnd, score));
        if (includeLatest) {
          latest = new LatestStress(hr.lastSampleTime(), score);
        }
      }

      slotStart = slotEnd;
    }

    // Status precedence: first match wins.
    if (!anyHrvUsable) {
      return emptyWindow(StressStatus.NO_HRV, windowStart, windowEnd, startBasis, null, null);
    }
    if (!anyHrPresent) {
      return emptyWindow(StressStatus.NO_HEART_RATE, windowStart, windowEnd, startBasis, null, null);
    }
    if (!baseline.ready()) {
      return emptyWindow(
          StressStatus.CALIBRATING,
          windowStart,
          windowEnd,
          startBasis,
          baseline.qualifyingDays(),
          REQUIRED_BASELINE_DAYS);
    }
    if (slots.isEmpty() || scoredWeight == 0) {
      return emptyWindow(StressStatus.NO_OVERLAP, windowStart, windowEnd, startBasis, null, null);
    }

    int average = roundHalfUp(weightedSum / scoredWeight);
    return new StressWindow(
        StressStatus.OK.name(),
        windowStart,
        windowEnd,
        startBasis,
        latest,
        average,
        lowest,
        highest,
        new LevelSec(lowSec, modSec, highSec),
        unmeasuredSec,
        excludedSec,
        List.copyOf(slots),
        null,
        null);
  }

  public static StressWindow noNightWindow() {
    return emptyWindow(StressStatus.NO_NIGHT, null, null, null, null, null);
  }

  private static StressWindow emptyWindow(
      StressStatus status,
      Instant start,
      Instant end,
      String startBasis,
      Integer baselineDays,
      Integer requiredDays) {
    return new StressWindow(
        status.name(),
        start,
        end,
        startBasis,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        List.of(),
        baselineDays,
        requiredDays);
  }

  private static boolean overlapsExercise(
      Instant slotStart, Instant slotEnd, List<ExerciseIntervalEntity> exercises) {
    for (ExerciseIntervalEntity ex : exercises) {
      Instant exclEnd = ex.endTime().plus(EXERCISE_COOLDOWN);
      if (slotStart.isBefore(exclEnd) && slotEnd.isAfter(ex.startTime())) {
        return true;
      }
    }
    return false;
  }

  private static long asleepOverlapSeconds(
      Instant slotStart, Instant slotEnd, List<StageSegment> stages) {
    Duration total = Duration.ZERO;
    for (StageSegment seg : stages) {
      if (!SleepStageName.valueOf(seg.stage()).isAsleep()) {
        continue;
      }
      Instant s = seg.start().isBefore(slotStart) ? slotStart : seg.start();
      Instant e = seg.end().isAfter(slotEnd) ? slotEnd : seg.end();
      if (e.isAfter(s)) {
        total = total.plus(Duration.between(s, e));
      }
    }
    return total.getSeconds();
  }

  private static List<TimedValue> ensureSorted(List<TimedValue> samples) {
    if (samples == null || samples.isEmpty()) {
      return List.of();
    }
    boolean sorted = true;
    for (int i = 1; i < samples.size(); i++) {
      if (samples.get(i).t().isBefore(samples.get(i - 1).t())) {
        sorted = false;
        break;
      }
    }
    if (sorted) {
      return samples;
    }
    List<TimedValue> copy = new ArrayList<>(samples);
    copy.sort(Comparator.comparing(TimedValue::t));
    return copy;
  }

  private static List<TimedValue> filterValidAndSortedHrv(List<TimedValue> hrvReadings) {
    if (hrvReadings == null || hrvReadings.isEmpty()) {
      return List.of();
    }
    List<TimedValue> valid = new ArrayList<>(hrvReadings.size());
    boolean sorted = true;
    Instant prev = null;
    for (TimedValue s : hrvReadings) {
      if (s.v() == null || s.v().compareTo(BigDecimal.ZERO) <= 0) {
        continue;
      }
      if (prev != null && s.t().isBefore(prev)) {
        sorted = false;
      }
      prev = s.t();
      valid.add(s);
    }
    if (!sorted) {
      valid.sort(Comparator.comparing(TimedValue::t));
    }
    return valid;
  }

  private static final class SampleCursor {
    private final List<TimedValue> sorted;
    private int index = 0;

    SampleCursor(List<TimedValue> sorted) {
      this.sorted = sorted;
    }

    SlotHr computeSlotHr(Instant slotStart, Instant slotEnd, boolean includeEnd) {
      int n = sorted.size();
      while (index < n && sorted.get(index).t().isBefore(slotStart)) {
        index++;
      }
      double sum = 0.0;
      int count = 0;
      Instant lastTime = null;
      while (index < n && inSlot(sorted.get(index).t(), slotStart, slotEnd, includeEnd)) {
        TimedValue s = sorted.get(index);
        if (s.v() != null) {
          sum += s.v().doubleValue();
          count++;
          lastTime = s.t();
        }
        index++;
      }
      if (count == 0) {
        return null;
      }
      return new SlotHr(sum / count, lastTime);
    }

    HrvSlotResult computeSlotH(
        Instant slotStart, Instant slotEnd, boolean includeEnd, int fallbackIdx) {
      int n = sorted.size();
      while (index < n && sorted.get(index).t().isBefore(slotStart)) {
        index++;
      }
      double sum = 0.0;
      int count = 0;
      while (index < n && inSlot(sorted.get(index).t(), slotStart, slotEnd, includeEnd)) {
        sum += Math.log(sorted.get(index).v().doubleValue());
        count++;
        index++;
      }
      if (count > 0) {
        return new HrvSlotResult(sum / count, fallbackIdx);
      }

      // Fallback: single nearest reading > 0 to slot midpoint within 30 minutes.
      long halfMs = Duration.between(slotStart, slotEnd).toMillis() / 2L;
      Instant midpoint = slotStart.plusMillis(halfMs);
      Instant windowLow = midpoint.minus(HRV_FALLBACK_MAX_DISTANCE);
      Instant windowHigh = midpoint.plus(HRV_FALLBACK_MAX_DISTANCE);
      long maxDistMs = HRV_FALLBACK_MAX_DISTANCE.toMillis();

      int nextFallback = fallbackIdx;
      while (nextFallback < n && sorted.get(nextFallback).t().isBefore(windowLow)) {
        nextFallback++;
      }

      TimedValue best = null;
      long bestDistMs = Long.MAX_VALUE;
      for (int j = nextFallback; j < n && !sorted.get(j).t().isAfter(windowHigh); j++) {
        TimedValue s = sorted.get(j);
        long distMs = Math.abs(Duration.between(midpoint, s.t()).toMillis());
        if (distMs <= maxDistMs
            && (distMs < bestDistMs
                || (distMs == bestDistMs && best != null && s.t().isBefore(best.t())))) {
          best = s;
          bestDistMs = distMs;
        }
      }
      return new HrvSlotResult(best != null ? Math.log(best.v().doubleValue()) : null, nextFallback);
    }
  }

  private record HrvSlotResult(Double h, int nextFallbackIdx) {}

  private static boolean inSlot(Instant t, Instant start, Instant end, boolean includeEnd) {
    if (t.isBefore(start)) {
      return false;
    }
    return includeEnd ? !t.isAfter(end) : t.isBefore(end);
  }

  private static double mean(List<Double> values) {
    double sum = 0.0;
    for (double v : values) {
      sum += v;
    }
    return sum / values.size();
  }

  private static double populationStdDev(List<Double> values, double mean) {
    double sq = 0.0;
    for (double v : values) {
      double d = v - mean;
      sq += d * d;
    }
    return Math.sqrt(sq / values.size());
  }

  private record SlotHr(double mean, Instant lastSampleTime) {}

  public record BaselineResult(
      boolean ready, int qualifyingDays, double muHR, double sdHR, double muH, double sdH) {}

  public record StressBands(List<Integer> low, List<Integer> moderate, List<Integer> high) {}

  public record StressResponse(
      LocalDate date,
      String method,
      StressBands bands,
      StressWindow awake,
      StressWindow duringSleep) {}

  public record StressWindow(
      String status,
      Instant start,
      Instant end,
      String startBasis,
      LatestStress latest,
      Integer average,
      Integer lowest,
      Integer highest,
      LevelSec levelSec,
      Long unmeasuredSec,
      Long excludedSec,
      List<StressSlot> slots,
      @JsonInclude(JsonInclude.Include.NON_NULL) Integer baselineDays,
      @JsonInclude(JsonInclude.Include.NON_NULL) Integer requiredDays) {}

  public record LatestStress(Instant t, int score) {}

  public record LevelSec(long low, long moderate, long high) {}

  public record StressSlot(Instant start, Instant end, int score) {}
}
