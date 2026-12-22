package com.nutritrack.diary.service;

import com.nutritrack.diary.domain.ActivityLog;
import com.nutritrack.diary.domain.ActivityLogRepository;
import com.nutritrack.diary.domain.MoodLog;
import com.nutritrack.diary.domain.MoodLogRepository;
import com.nutritrack.diary.domain.SleepLog;
import com.nutritrack.diary.domain.SleepLogRepository;
import com.nutritrack.diary.domain.WellnessSource;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WellnessService {

  public static final int DEFAULT_STEPS_TARGET = 10_000;
  public static final int DEFAULT_ACTIVE_MINUTES_TARGET = 45;
  public static final int DEFAULT_SLEEP_MIN_TARGET = 480;
  public static final int SLEEP_WINDOW_DAYS = 7;
  public static final double SCHEDULE_ZERO_STD_MINUTES = 120.0;
  public static final int MAX_SLEEP_DURATION_MIN = 1_440;
  public static final int MAX_SOURCE_ID_LENGTH = 128;

  private static final double MINUTES_PER_DAY = 1_440.0;
  private static final double TWO_PI = 2.0 * Math.PI;
  private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

  private final SleepLogRepository sleepRepository;
  private final ActivityLogRepository activityRepository;
  private final MoodLogRepository moodRepository;

  public WellnessService(
      SleepLogRepository sleepRepository,
      ActivityLogRepository activityRepository,
      MoodLogRepository moodRepository) {
    this.sleepRepository = sleepRepository;
    this.activityRepository = activityRepository;
    this.moodRepository = moodRepository;
  }

  @Transactional
  public UpsertResult<SleepLog> upsertSleep(
      UUID userId,
      OffsetDateTime startedAt,
      OffsetDateTime endedAt,
      Integer qualityScore,
      WellnessSource source,
      String sourceId) {
    if (startedAt == null || endedAt == null) {
      throw new IllegalArgumentException("startedAt and endedAt are required");
    }
    Instant startedInstant = startedAt.toInstant();
    Instant endedInstant = endedAt.toInstant();
    if (!endedInstant.isAfter(startedInstant)) {
      throw new IllegalArgumentException("endedAt must be strictly after startedAt");
    }
    int durationMin = computeDurationMin(startedInstant, endedInstant);
    if (durationMin > MAX_SLEEP_DURATION_MIN) {
      throw new IllegalArgumentException(
          "Sleep duration must not exceed " + MAX_SLEEP_DURATION_MIN + " minutes");
    }
    if (qualityScore != null && (qualityScore < 0 || qualityScore > 100)) {
      throw new IllegalArgumentException("qualityScore must be between 0 and 100");
    }

    WellnessSource effectiveSource = resolveSource(source, sourceId);
    LocalDate wakeDate = endedAt.toLocalDate();

    if (effectiveSource == WellnessSource.HEALTH_CONNECT) {
      Optional<SleepLog> existing =
          sleepRepository.findByUserIdAndSourceAndSourceId(userId, effectiveSource, sourceId);
      if (existing.isPresent()) {
        SleepLog sleep = existing.get();
        sleep.setStartedAt(startedInstant);
        sleep.setEndedAt(endedInstant);
        sleep.setDurationMin(durationMin);
        sleep.setQualityScore(qualityScore);
        sleep.setWakeDate(wakeDate);
        return new UpsertResult<>(sleepRepository.save(sleep), false);
      }
    }

    SleepLog sleep = new SleepLog();
    sleep.setId(UUID.randomUUID());
    sleep.setUserId(userId);
    sleep.setStartedAt(startedInstant);
    sleep.setEndedAt(endedInstant);
    sleep.setDurationMin(durationMin);
    sleep.setQualityScore(qualityScore);
    sleep.setWakeDate(wakeDate);
    sleep.setCreatedAt(Instant.now());
    sleep.setSource(effectiveSource);
    sleep.setSourceId(effectiveSource == WellnessSource.HEALTH_CONNECT ? sourceId : null);
    return new UpsertResult<>(sleepRepository.save(sleep), true);
  }

  @Transactional(readOnly = true)
  public List<SleepLog> listSleep(UUID userId, LocalDate date) {
    return sleepRepository.findByUserIdAndWakeDateOrderByEndedAtDescCreatedAtDesc(userId, date);
  }

  @Transactional
  public void deleteSleep(UUID userId, UUID id) {
    SleepLog sleep =
        sleepRepository
            .findByIdAndUserId(id, userId)
            .orElseThrow(() -> new WellnessLogNotFoundException("Sleep", id));
    sleepRepository.delete(sleep);
  }

  @Transactional
  public UpsertResult<ActivityLog> upsertActivity(
      UUID userId,
      int steps,
      Integer activeMinutes,
      OffsetDateTime loggedAt,
      WellnessSource source,
      String sourceId) {
    if (steps < 0 || steps > 1_000_000) {
      throw new IllegalArgumentException("steps must be between 0 and 1000000");
    }
    if (activeMinutes != null && activeMinutes < 0) {
      throw new IllegalArgumentException("activeMinutes must be non-negative");
    }
    WellnessSource effectiveSource = resolveSource(source, sourceId);
    OffsetDateTime effectiveLoggedAt =
        loggedAt == null ? OffsetDateTime.now(ZoneOffset.UTC) : loggedAt;
    Instant loggedInstant = effectiveLoggedAt.toInstant();
    LocalDate day = effectiveLoggedAt.toLocalDate();

    if (effectiveSource == WellnessSource.HEALTH_CONNECT) {
      Optional<ActivityLog> existing =
          activityRepository.findByUserIdAndSourceAndSourceId(userId, effectiveSource, sourceId);
      if (existing.isPresent()) {
        ActivityLog activity = existing.get();
        activity.setSteps(steps);
        activity.setActiveMinutes(activeMinutes);
        activity.setLoggedAt(loggedInstant);
        activity.setDay(day);
        return new UpsertResult<>(activityRepository.save(activity), false);
      }
    }

    ActivityLog activity = new ActivityLog();
    activity.setId(UUID.randomUUID());
    activity.setUserId(userId);
    activity.setSteps(steps);
    activity.setActiveMinutes(activeMinutes);
    activity.setLoggedAt(loggedInstant);
    activity.setDay(day);
    activity.setCreatedAt(Instant.now());
    activity.setSource(effectiveSource);
    activity.setSourceId(effectiveSource == WellnessSource.HEALTH_CONNECT ? sourceId : null);
    return new UpsertResult<>(activityRepository.save(activity), true);
  }

  @Transactional(readOnly = true)
  public List<ActivityLog> listActivity(UUID userId, LocalDate date) {
    return activityRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);
  }

  @Transactional
  public void deleteActivity(UUID userId, UUID id) {
    ActivityLog activity =
        activityRepository
            .findByIdAndUserId(id, userId)
            .orElseThrow(() -> new WellnessLogNotFoundException("Activity", id));
    activityRepository.delete(activity);
  }

  @Transactional
  public MoodLog createMood(UUID userId, int score, String label, OffsetDateTime loggedAt) {
    if (score < 1 || score > 5) {
      throw new IllegalArgumentException("score must be between 1 and 5");
    }
    OffsetDateTime effectiveLoggedAt =
        loggedAt == null ? OffsetDateTime.now(ZoneOffset.UTC) : loggedAt;

    MoodLog mood = new MoodLog();
    mood.setId(UUID.randomUUID());
    mood.setUserId(userId);
    mood.setScore(score);
    mood.setLabel(label);
    mood.setLoggedAt(effectiveLoggedAt.toInstant());
    mood.setDay(effectiveLoggedAt.toLocalDate());
    mood.setCreatedAt(Instant.now());
    mood.setSource(WellnessSource.MANUAL);
    return moodRepository.save(mood);
  }

  @Transactional(readOnly = true)
  public List<MoodLog> listMood(UUID userId, LocalDate date) {
    return moodRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);
  }

  @Transactional
  public void deleteMood(UUID userId, UUID id) {
    MoodLog mood =
        moodRepository
            .findByIdAndUserId(id, userId)
            .orElseThrow(() -> new WellnessLogNotFoundException("Mood", id));
    moodRepository.delete(mood);
  }

  @Transactional(readOnly = true)
  public WellnessSummary summarize(UUID userId, LocalDate date, ZoneId zone) {
    LocalDate windowStart = date.minusDays(SLEEP_WINDOW_DAYS - 1L);
    List<SleepLog> windowSleepLogs =
        sleepRepository.findByUserIdAndWakeDateBetweenOrderByWakeDateAscEndedAtDescCreatedAtDesc(
            userId, windowStart, date);
    List<SleepLog> sleepLogs =
        windowSleepLogs.stream().filter(log -> date.equals(log.getWakeDate())).toList();
    List<SleepLog> primaryNights = selectPrimaryNightPerDate(windowSleepLogs);
    List<ActivityLog> activityLogs =
        activityRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);
    List<MoodLog> moodLogs =
        moodRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);

    SleepSummary sleepSummary = sleepLogs.isEmpty() ? null : toSleepSummary(sleepLogs.get(0), zone);
    ActivitySummary activitySummary =
        activityLogs.isEmpty() ? null : toActivitySummary(activityLogs);
    MoodSummary moodSummary = moodLogs.isEmpty() ? null : toMoodSummary(moodLogs.get(0));
    Integer sleepDebtMin = computeSleepDebtMin(primaryNights, DEFAULT_SLEEP_MIN_TARGET);
    Integer scheduleScore = computeScheduleScore(primaryNights, zone);

    return new WellnessSummary(
        date,
        new WellnessTargets(
            DEFAULT_STEPS_TARGET, DEFAULT_ACTIVE_MINUTES_TARGET, DEFAULT_SLEEP_MIN_TARGET),
        sleepSummary,
        activitySummary,
        moodSummary,
        sleepDebtMin,
        scheduleScore);
  }

  public static Integer computeSleepDebtMin(List<SleepLog> primaryNights, int targetMin) {
    if (primaryNights == null || primaryNights.isEmpty()) {
      return null;
    }
    int debt = 0;
    for (SleepLog night : primaryNights) {
      debt += Math.max(0, targetMin - night.getDurationMin());
    }
    return debt;
  }

  public static Integer computeScheduleScore(List<SleepLog> primaryNights, ZoneId zone) {
    if (primaryNights == null || primaryNights.size() < 2) {
      return null;
    }
    List<Integer> bedtimeMinutes = new ArrayList<>(primaryNights.size());
    List<Integer> wakeMinutes = new ArrayList<>(primaryNights.size());
    for (SleepLog night : primaryNights) {
      LocalTime bed = night.getStartedAt().atZone(zone).toLocalTime();
      LocalTime wake = night.getEndedAt().atZone(zone).toLocalTime();
      bedtimeMinutes.add(bed.getHour() * 60 + bed.getMinute());
      wakeMinutes.add(wake.getHour() * 60 + wake.getMinute());
    }
    double bedtimeStd = circularStdDevMinutes(bedtimeMinutes);
    double wakeStd = circularStdDevMinutes(wakeMinutes);
    double combinedStd = (bedtimeStd + wakeStd) / 2.0;
    double rawScore = 100.0 * (1.0 - (combinedStd / SCHEDULE_ZERO_STD_MINUTES));
    return (int) Math.max(0, Math.min(100, Math.round(rawScore)));
  }

  private static List<SleepLog> selectPrimaryNightPerDate(List<SleepLog> logs) {
    Map<LocalDate, SleepLog> bestByDate = new LinkedHashMap<>();
    for (SleepLog log : logs) {
      SleepLog current = bestByDate.get(log.getWakeDate());
      if (current == null || isPreferredNightLog(log, current)) {
        bestByDate.put(log.getWakeDate(), log);
      }
    }
    return new ArrayList<>(bestByDate.values());
  }

  private static boolean isPreferredNightLog(SleepLog candidate, SleepLog current) {
    if (candidate.getDurationMin() != current.getDurationMin()) {
      return candidate.getDurationMin() > current.getDurationMin();
    }
    int endedCmp = candidate.getEndedAt().compareTo(current.getEndedAt());
    if (endedCmp != 0) {
      return endedCmp > 0;
    }
    if (candidate.getCreatedAt() == null || current.getCreatedAt() == null) {
      return false;
    }
    return candidate.getCreatedAt().isAfter(current.getCreatedAt());
  }

  private static double circularStdDevMinutes(List<Integer> minutesOfDay) {
    double sinSum = 0.0;
    double cosSum = 0.0;
    for (int minute : minutesOfDay) {
      double angle = TWO_PI * (minute / MINUTES_PER_DAY);
      sinSum += Math.sin(angle);
      cosSum += Math.cos(angle);
    }
    double meanSin = sinSum / minutesOfDay.size();
    double meanCos = cosSum / minutesOfDay.size();
    if (Math.hypot(meanSin, meanCos) < 1e-9) {
      return MINUTES_PER_DAY / 4.0;
    }
    double meanAngle = Math.atan2(meanSin, meanCos);
    double sumSq = 0.0;
    for (int minute : minutesOfDay) {
      double angle = TWO_PI * (minute / MINUTES_PER_DAY);
      double delta = Math.atan2(Math.sin(angle - meanAngle), Math.cos(angle - meanAngle));
      double diffMin = delta * (MINUTES_PER_DAY / TWO_PI);
      sumSq += diffMin * diffMin;
    }
    return Math.sqrt(sumSq / minutesOfDay.size());
  }

  public static WellnessSource resolveSource(WellnessSource source, String sourceId) {
    WellnessSource effectiveSource = source == null ? WellnessSource.MANUAL : source;
    if (effectiveSource == WellnessSource.MANUAL) {
      if (sourceId != null) {
        throw new IllegalArgumentException("sourceId is not allowed when source is MANUAL");
      }
      return WellnessSource.MANUAL;
    }
    if (sourceId == null || sourceId.isBlank()) {
      throw new IllegalArgumentException("sourceId is required when source is HEALTH_CONNECT");
    }
    if (sourceId.length() > MAX_SOURCE_ID_LENGTH) {
      throw new IllegalArgumentException(
          "sourceId must not exceed " + MAX_SOURCE_ID_LENGTH + " characters");
    }
    return WellnessSource.HEALTH_CONNECT;
  }

  public static int computeDurationMin(Instant startedAt, Instant endedAt) {
    long millis = Duration.between(startedAt, endedAt).toMillis();
    return (int) Math.round(millis / 60_000.0);
  }

  public static String qualityLabel(Integer qualityScore) {
    if (qualityScore == null) {
      return null;
    }
    if (qualityScore >= 80) {
      return "Good";
    }
    if (qualityScore >= 60) {
      return "Fair";
    }
    return "Low";
  }

  private static SleepSummary toSleepSummary(SleepLog sleep, ZoneId zone) {
    return new SleepSummary(
        sleep.getId(),
        sleep.getDurationMin(),
        sleep.getQualityScore(),
        qualityLabel(sleep.getQualityScore()),
        sleep.getStartedAt().atZone(zone).toLocalTime().format(HH_MM),
        sleep.getEndedAt().atZone(zone).toLocalTime().format(HH_MM));
  }

  private static ActivitySummary toActivitySummary(List<ActivityLog> activityLogs) {
    long totalSteps = 0;
    boolean hasActiveMinutes = false;
    long totalActiveMinutes = 0;
    for (ActivityLog log : activityLogs) {
      totalSteps += log.getSteps();
      if (log.getActiveMinutes() != null) {
        hasActiveMinutes = true;
        totalActiveMinutes += log.getActiveMinutes();
      }
    }
    return new ActivitySummary(
        activityLogs.get(0).getId(), totalSteps, hasActiveMinutes ? totalActiveMinutes : null);
  }

  private static MoodSummary toMoodSummary(MoodLog mood) {
    return new MoodSummary(mood.getId(), mood.getScore(), mood.getLabel());
  }

  public record UpsertResult<T>(T entity, boolean created) {}

  public record WellnessTargets(int steps, int activeMinutes, int sleepMin) {}

  public record SleepSummary(
      UUID sleepId,
      int durationMin,
      Integer qualityScore,
      String qualityLabel,
      String bedtime,
      String wakeTime) {}

  public record ActivitySummary(UUID activityId, long steps, Long activeMinutes) {}

  public record MoodSummary(UUID moodId, int score, String label) {}

  public record WellnessSummary(
      LocalDate date,
      WellnessTargets targets,
      SleepSummary sleep,
      ActivitySummary activity,
      MoodSummary mood,
      Integer sleepDebtMin,
      Integer scheduleScore) {}
}
