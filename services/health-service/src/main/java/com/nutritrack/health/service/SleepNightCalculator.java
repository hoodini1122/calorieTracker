package com.nutritrack.health.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.nutritrack.health.persistence.HealthV5Repository.MovementEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepSessionEntity;
import com.nutritrack.health.persistence.HealthV5Repository.SleepStageEntity;
import com.nutritrack.health.persistence.HealthV5Repository.TimedValue;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** Pure computations for v5 sleep nights, stage tiling, overnight vitals and movement clipping. */
public final class SleepNightCalculator {

  private static final Duration FRAGMENT_JOIN_GAP = Duration.ofMinutes(60);
  private static final long THIN_BIN_MILLIS = 30_000L;

  private SleepNightCalculator() {}

  public enum SleepStageName {
    AWAKE,
    REM,
    LIGHT,
    DEEP,
    ASLEEP_UNSPECIFIED,
    UNKNOWN;

    public boolean isAsleep() {
      return this == LIGHT || this == DEEP || this == REM || this == ASLEEP_UNSPECIFIED;
    }
  }

  public static SleepStageName mapStageCode(short code) {
    return switch (code) {
      case 4 -> SleepStageName.LIGHT;
      case 5 -> SleepStageName.DEEP;
      case 6 -> SleepStageName.REM;
      case 1, 3, 7 -> SleepStageName.AWAKE;
      case 2 -> SleepStageName.ASLEEP_UNSPECIFIED;
      default -> SleepStageName.UNKNOWN;
    };
  }

  public static ComputedNight selectNight(
      List<SleepSessionEntity> sessions, Map<Long, List<SleepStageEntity>> stagesByRecordId) {
    if (sessions == null || sessions.isEmpty()) {
      return null;
    }

    // Group by data_origin; keep origin with largest total duration, tie-break alphabetically.
    Map<String, List<SleepSessionEntity>> byOrigin = new LinkedHashMap<>();
    for (SleepSessionEntity s : sessions) {
      byOrigin.computeIfAbsent(s.dataOrigin(), k -> new ArrayList<>()).add(s);
    }

    String winningOrigin = null;
    Duration winningDuration = null;
    for (Map.Entry<String, List<SleepSessionEntity>> entry : byOrigin.entrySet()) {
      Duration total = Duration.ZERO;
      for (SleepSessionEntity s : entry.getValue()) {
        Duration d = Duration.between(s.startTime(), s.endTime());
        if (!d.isNegative()) {
          total = total.plus(d);
        }
      }
      if (winningOrigin == null
          || total.compareTo(winningDuration) > 0
          || (total.equals(winningDuration) && entry.getKey().compareTo(winningOrigin) < 0)) {
        winningOrigin = entry.getKey();
        winningDuration = total;
      }
    }

    List<SleepSessionEntity> originSessions = new ArrayList<>(byOrigin.get(winningOrigin));
    originSessions.sort(
        Comparator.comparing(SleepSessionEntity::startTime)
            .thenComparing(SleepSessionEntity::endTime)
            .thenComparingLong(SleepSessionEntity::id));

    // Join neighbours when next starts at most 60 minutes after latest end so far.
    List<SessionGroup> groups = new ArrayList<>();
    for (SleepSessionEntity s : originSessions) {
      if (groups.isEmpty()) {
        groups.add(SessionGroup.start(s));
        continue;
      }
      SessionGroup last = groups.get(groups.size() - 1);
      if (!s.startTime().isAfter(last.end.plus(FRAGMENT_JOIN_GAP))) {
        last.add(s);
      } else {
        groups.add(SessionGroup.start(s));
      }
    }

    // Pick group with longest span; tie-break by later end.
    SessionGroup chosen = null;
    Duration chosenSpan = null;
    for (SessionGroup g : groups) {
      Duration span = Duration.between(g.start, g.end);
      if (chosen == null
          || span.compareTo(chosenSpan) > 0
          || (span.equals(chosenSpan) && g.end.isAfter(chosen.end))) {
        chosen = g;
        chosenSpan = span;
      }
    }

    Instant nightStart = chosen.start;
    Instant nightEnd = chosen.end;
    long inBedSec = Math.max(0L, Duration.between(nightStart, nightEnd).getSeconds());

    List<SleepStageEntity> rawStages = new ArrayList<>();
    for (long id : chosen.sessionIds) {
      List<SleepStageEntity> forRecord = stagesByRecordId.get(id);
      if (forRecord != null && !forRecord.isEmpty()) {
        rawStages.addAll(forRecord);
      }
    }
    boolean hasStageRows = !rawStages.isEmpty();

    List<StageSegment> tiled = tileStages(nightStart, nightEnd, rawStages);

    Map<SleepStageName, Duration> durByStage = new EnumMap<>(SleepStageName.class);
    for (SleepStageName n : SleepStageName.values()) {
      durByStage.put(n, Duration.ZERO);
    }
    for (StageSegment seg : tiled) {
      SleepStageName name = SleepStageName.valueOf(seg.stage());
      durByStage.put(name, durByStage.get(name).plus(Duration.between(seg.start(), seg.end())));
    }

    long awakeSec = durByStage.get(SleepStageName.AWAKE).getSeconds();
    long remSec = durByStage.get(SleepStageName.REM).getSeconds();
    long lightSec = durByStage.get(SleepStageName.LIGHT).getSeconds();
    long deepSec = durByStage.get(SleepStageName.DEEP).getSeconds();
    long asleepUnspecifiedSec = durByStage.get(SleepStageName.ASLEEP_UNSPECIFIED).getSeconds();
    long unknownSec = durByStage.get(SleepStageName.UNKNOWN).getSeconds();

    String asleepBasis = hasStageRows ? "STAGES" : "SESSION";
    long asleepSec = hasStageRows ? (lightSec + deepSec + remSec + asleepUnspecifiedSec) : inBedSec;

    NightSummary summary =
        new NightSummary(
            List.copyOf(chosen.sessionIds),
            nightStart,
            nightEnd,
            chosen.startOffsetSec,
            chosen.endOffsetSec,
            winningOrigin,
            inBedSec,
            asleepSec,
            asleepBasis,
            new StageSec(awakeSec, remSec, lightSec, deepSec, asleepUnspecifiedSec, unknownSec));

    return new ComputedNight(summary, tiled);
  }

  private static List<StageSegment> tileStages(
      Instant nightStart, Instant nightEnd, List<SleepStageEntity> rawStages) {
    if (!nightEnd.isAfter(nightStart)) {
      return List.of();
    }

    record ClippedStage(Instant start, Instant end, SleepStageName stage) {}

    List<ClippedStage> clipped = new ArrayList<>();
    for (SleepStageEntity raw : rawStages) {
      Instant s = raw.startTime().isBefore(nightStart) ? nightStart : raw.startTime();
      Instant e = raw.endTime().isAfter(nightEnd) ? nightEnd : raw.endTime();
      if (e.isAfter(s)) {
        clipped.add(new ClippedStage(s, e, mapStageCode(raw.stage())));
      }
    }
    clipped.sort(
        Comparator.comparing(ClippedStage::start)
            .thenComparing(ClippedStage::end)
            .thenComparing(ClippedStage::stage));

    List<StageSegment> merged = new ArrayList<>();
    Instant cursor = nightStart;
    for (ClippedStage cs : clipped) {
      if (cs.start.isAfter(cursor)) {
        appendOrMerge(merged, cursor, cs.start, SleepStageName.UNKNOWN);
        cursor = cs.start;
      }
      Instant effStart = cs.start.isBefore(cursor) ? cursor : cs.start;
      if (cs.end.isAfter(effStart)) {
        appendOrMerge(merged, effStart, cs.end, cs.stage);
        cursor = cs.end;
      }
    }
    if (cursor.isBefore(nightEnd)) {
      appendOrMerge(merged, cursor, nightEnd, SleepStageName.UNKNOWN);
    }
    return List.copyOf(merged);
  }

  private static void appendOrMerge(
      List<StageSegment> list, Instant start, Instant end, SleepStageName stage) {
    if (!end.isAfter(start)) {
      return;
    }
    String stageName = stage.name();
    if (!list.isEmpty()) {
      StageSegment prev = list.get(list.size() - 1);
      if (prev.stage().equals(stageName) && prev.end().equals(start)) {
        list.set(list.size() - 1, new StageSegment(prev.start(), end, stageName));
        return;
      }
    }
    list.add(new StageSegment(start, end, stageName));
  }

  public static VitalSeries computeVitalSeries(
      String metric, String unit, Instant nightStart, List<TimedValue> rawSamples) {
    List<TimedValue> deduped = dedupByTimestamp(rawSamples);
    if (deduped.isEmpty()) {
      return new VitalSeries(metric, unit, null, null, null, 0, List.of());
    }

    BigDecimal sum = BigDecimal.ZERO;
    BigDecimal min = null;
    BigDecimal max = null;
    for (TimedValue tv : deduped) {
      BigDecimal v = tv.v();
      sum = sum.add(v);
      if (min == null || v.compareTo(min) < 0) {
        min = v;
      }
      if (max == null || v.compareTo(max) > 0) {
        max = v;
      }
    }
    BigDecimal avg = sum.divide(BigDecimal.valueOf(deduped.size()), 2, RoundingMode.HALF_UP);

    // Thin only what is returned: keep first sample in each 30-second bin from nightStart.
    List<TimedValue> thinned = new ArrayList<>();
    Set<Long> seenBins = new HashSet<>();
    for (TimedValue tv : deduped) {
      long offsetMs = Duration.between(nightStart, tv.t()).toMillis();
      long bin = Math.floorDiv(offsetMs, THIN_BIN_MILLIS);
      if (seenBins.add(bin)) {
        thinned.add(tv);
      }
    }

    return new VitalSeries(metric, unit, avg, min, max, deduped.size(), List.copyOf(thinned));
  }

  public static VitalStats computeVitalStats(List<TimedValue> rawSamples) {
    List<TimedValue> deduped = dedupByTimestamp(rawSamples);
    if (deduped.isEmpty()) {
      return new VitalStats(null, null, null, 0);
    }
    BigDecimal sum = BigDecimal.ZERO;
    BigDecimal min = null;
    BigDecimal max = null;
    for (TimedValue tv : deduped) {
      BigDecimal v = tv.v();
      sum = sum.add(v);
      if (min == null || v.compareTo(min) < 0) {
        min = v;
      }
      if (max == null || v.compareTo(max) > 0) {
        max = v;
      }
    }
    BigDecimal avg = sum.divide(BigDecimal.valueOf(deduped.size()), 2, RoundingMode.HALF_UP);
    return new VitalStats(avg, min, max, deduped.size());
  }

  public static List<TimedValue> dedupByTimestamp(List<TimedValue> rawSamples) {
    if (rawSamples == null || rawSamples.isEmpty()) {
      return List.of();
    }
    Map<Instant, List<BigDecimal>> grouped = new TreeMap<>();
    for (TimedValue tv : rawSamples) {
      if (tv.v() == null) {
        continue;
      }
      grouped.computeIfAbsent(tv.t(), k -> new ArrayList<>()).add(tv.v());
    }
    List<TimedValue> out = new ArrayList<>(grouped.size());
    for (Map.Entry<Instant, List<BigDecimal>> entry : grouped.entrySet()) {
      List<BigDecimal> values = entry.getValue();
      if (values.size() == 1) {
        out.add(new TimedValue(entry.getKey(), values.get(0)));
      } else {
        BigDecimal sum = BigDecimal.ZERO;
        for (BigDecimal v : values) {
          sum = sum.add(v);
        }
        BigDecimal avg =
            sum.divide(BigDecimal.valueOf(values.size()), 4, RoundingMode.HALF_UP)
                .stripTrailingZeros();
        if (avg.scale() < 0) {
          avg = avg.setScale(0);
        }
        out.add(new TimedValue(entry.getKey(), avg));
      }
    }
    return out;
  }

  public static MovementSeries clipMovement(
      Instant nightStart, Instant nightEnd, List<MovementEntity> records) {
    if (records == null || records.isEmpty()) {
      return null;
    }
    List<MovementPoint> points = new ArrayList<>();
    for (MovementEntity r : records) {
      Instant s = r.start().isBefore(nightStart) ? nightStart : r.start();
      Instant e = r.end().isAfter(nightEnd) ? nightEnd : r.end();
      if (e.isAfter(s)) {
        points.add(new MovementPoint(s, e, r.v()));
      }
    }
    return points.isEmpty() ? null : new MovementSeries(List.copyOf(points));
  }

  private static final class SessionGroup {
    Instant start;
    Instant end;
    Integer startOffsetSec;
    Integer endOffsetSec;
    final List<Long> sessionIds = new ArrayList<>();

    static SessionGroup start(SleepSessionEntity s) {
      SessionGroup g = new SessionGroup();
      g.start = s.startTime();
      g.end = s.endTime();
      g.startOffsetSec = s.startOffsetSec();
      g.endOffsetSec = s.endOffsetSec();
      g.sessionIds.add(s.id());
      return g;
    }

    void add(SleepSessionEntity s) {
      sessionIds.add(s.id());
      if (s.startTime().isBefore(start)) {
        start = s.startTime();
        startOffsetSec = s.startOffsetSec();
      }
      if (s.endTime().isAfter(end)) {
        end = s.endTime();
        endOffsetSec = s.endOffsetSec();
      }
    }
  }

  public record ComputedNight(NightSummary summary, List<StageSegment> stages) {}

  public record NightSummary(
      List<Long> sessionIds,
      Instant start,
      Instant end,
      Integer startOffsetSec,
      Integer endOffsetSec,
      String dataOrigin,
      long inBedSec,
      long asleepSec,
      String asleepBasis,
      StageSec stageSec) {}

  public record StageSec(
      @JsonProperty("AWAKE") long awake,
      @JsonProperty("REM") long rem,
      @JsonProperty("LIGHT") long light,
      @JsonProperty("DEEP") long deep,
      @JsonProperty("ASLEEP_UNSPECIFIED") long asleepUnspecified,
      @JsonProperty("UNKNOWN") long unknown) {}

  public record StageSegment(Instant start, Instant end, String stage) {}

  public record VitalSeries(
      String metric,
      String unit,
      BigDecimal avg,
      BigDecimal min,
      BigDecimal max,
      int count,
      List<TimedValue> samples) {}

  public record VitalStats(BigDecimal avg, BigDecimal min, BigDecimal max, int count) {}

  public record MovementSeries(List<MovementPoint> points) {}

  public record MovementPoint(Instant start, Instant end, BigDecimal v) {}
}
