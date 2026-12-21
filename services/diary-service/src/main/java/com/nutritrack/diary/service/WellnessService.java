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
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WellnessService {

  public static final int DEFAULT_STEPS_TARGET = 10_000;
  public static final int DEFAULT_ACTIVE_MINUTES_TARGET = 45;
  public static final int DEFAULT_SLEEP_MIN_TARGET = 480;
  public static final int MAX_SLEEP_DURATION_MIN = 1_440;
  public static final int MAX_SOURCE_ID_LENGTH = 128;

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
      String note,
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
        sleep.setNote(note);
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
    sleep.setNote(note);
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
    List<SleepLog> sleepLogs =
        sleepRepository.findByUserIdAndWakeDateOrderByEndedAtDescCreatedAtDesc(userId, date);
    List<ActivityLog> activityLogs =
        activityRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);
    List<MoodLog> moodLogs =
        moodRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, date);

    SleepSummary sleepSummary = sleepLogs.isEmpty() ? null : toSleepSummary(sleepLogs.get(0), zone);
    ActivitySummary activitySummary =
        activityLogs.isEmpty() ? null : toActivitySummary(activityLogs);
    MoodSummary moodSummary = moodLogs.isEmpty() ? null : toMoodSummary(moodLogs.get(0));

    return new WellnessSummary(
        date,
        new WellnessTargets(
            DEFAULT_STEPS_TARGET, DEFAULT_ACTIVE_MINUTES_TARGET, DEFAULT_SLEEP_MIN_TARGET),
        sleepSummary,
        activitySummary,
        moodSummary);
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
      MoodSummary mood) {}
}
