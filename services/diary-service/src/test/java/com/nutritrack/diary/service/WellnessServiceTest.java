package com.nutritrack.diary.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nutritrack.diary.domain.ActivityLog;
import com.nutritrack.diary.domain.ActivityLogRepository;
import com.nutritrack.diary.domain.MoodLogRepository;
import com.nutritrack.diary.domain.SleepLog;
import com.nutritrack.diary.domain.SleepLogRepository;
import com.nutritrack.diary.domain.WellnessSource;
import com.nutritrack.diary.service.WellnessService.UpsertResult;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class WellnessServiceTest {

  private SleepLogRepository sleepRepository;
  private ActivityLogRepository activityRepository;
  private MoodLogRepository moodRepository;
  private WellnessService service;

  @BeforeEach
  void setUp() {
    sleepRepository = mock(SleepLogRepository.class);
    activityRepository = mock(ActivityLogRepository.class);
    moodRepository = mock(MoodLogRepository.class);
    service = new WellnessService(sleepRepository, activityRepository, moodRepository);
    when(sleepRepository.save(any(SleepLog.class))).thenAnswer(inv -> inv.getArgument(0));
    when(activityRepository.save(any(ActivityLog.class))).thenAnswer(inv -> inv.getArgument(0));
  }

  @ParameterizedTest
  @CsvSource({"100,Good", "80,Good", "79,Fair", "60,Fair", "59,Low", "0,Low"})
  void qualityLabelMapsScoreThresholds(int score, String expected) {
    assertThat(WellnessService.qualityLabel(score)).isEqualTo(expected);
  }

  @Test
  void qualityLabelReturnsNullWhenScoreIsNull() {
    assertThat(WellnessService.qualityLabel(null)).isNull();
  }

  @Test
  void computeDurationMinRoundsToNearestMinute() {
    Instant start = Instant.parse("2026-07-21T23:18:00Z");
    assertThat(WellnessService.computeDurationMin(start, start.plusSeconds(462 * 60L)))
        .isEqualTo(462);
    assertThat(WellnessService.computeDurationMin(start, start.plusSeconds(462 * 60L + 29)))
        .isEqualTo(462);
    assertThat(WellnessService.computeDurationMin(start, start.plusSeconds(462 * 60L + 30)))
        .isEqualTo(463);
  }

  @Test
  void upsertSleepUsesOffsetLocalDateAsWakeDateAndDefaultsToManual() {
    UpsertResult<SleepLog> result =
        service.upsertSleep(
            UUID.randomUUID(),
            OffsetDateTime.parse("2026-07-21T17:00:00+02:00"),
            OffsetDateTime.parse("2026-07-22T01:00:00+02:00"),
            84,
            null,
            null);

    assertThat(result.created()).isTrue();
    SleepLog saved = result.entity();
    assertThat(saved.getDurationMin()).isEqualTo(480);
    assertThat(saved.getWakeDate()).isEqualTo(LocalDate.of(2026, 7, 22));
    assertThat(saved.getStartedAt()).isEqualTo(Instant.parse("2026-07-21T15:00:00Z"));
    assertThat(saved.getEndedAt()).isEqualTo(Instant.parse("2026-07-21T23:00:00Z"));
    assertThat(saved.getSource()).isEqualTo(WellnessSource.MANUAL);
    assertThat(saved.getSourceId()).isNull();
  }

  @Test
  void upsertSleepUpdatesExistingHealthConnectRow() {
    UUID userId = UUID.randomUUID();
    UUID existingId = UUID.randomUUID();
    SleepLog existing = new SleepLog();
    existing.setId(existingId);
    existing.setUserId(userId);
    existing.setSource(WellnessSource.HEALTH_CONNECT);
    existing.setSourceId("hc-sleep-1");
    existing.setCreatedAt(Instant.parse("2026-07-22T06:00:00Z"));
    when(sleepRepository.findByUserIdAndSourceAndSourceId(
            userId, WellnessSource.HEALTH_CONNECT, "hc-sleep-1"))
        .thenReturn(Optional.of(existing));

    UpsertResult<SleepLog> result =
        service.upsertSleep(
            userId,
            OffsetDateTime.parse("2026-07-21T23:00:00Z"),
            OffsetDateTime.parse("2026-07-22T07:30:00Z"),
            90,
            WellnessSource.HEALTH_CONNECT,
            "hc-sleep-1");

    assertThat(result.created()).isFalse();
    assertThat(result.entity().getId()).isEqualTo(existingId);
    assertThat(result.entity().getDurationMin()).isEqualTo(510);
    assertThat(result.entity().getQualityScore()).isEqualTo(90);
  }

  @Test
  void upsertActivityUpdatesExistingHealthConnectRow() {
    UUID userId = UUID.randomUUID();
    UUID existingId = UUID.randomUUID();
    ActivityLog existing = new ActivityLog();
    existing.setId(existingId);
    existing.setUserId(userId);
    existing.setSource(WellnessSource.HEALTH_CONNECT);
    existing.setSourceId("hc-act-1");
    existing.setCreatedAt(Instant.parse("2026-07-22T10:00:00Z"));
    when(activityRepository.findByUserIdAndSourceAndSourceId(
            userId, WellnessSource.HEALTH_CONNECT, "hc-act-1"))
        .thenReturn(Optional.of(existing));

    UpsertResult<ActivityLog> result =
        service.upsertActivity(
            userId,
            8500,
            35,
            OffsetDateTime.parse("2026-07-23T09:00:00Z"),
            WellnessSource.HEALTH_CONNECT,
            "hc-act-1");

    assertThat(result.created()).isFalse();
    assertThat(result.entity().getId()).isEqualTo(existingId);
    assertThat(result.entity().getSteps()).isEqualTo(8500);
    assertThat(result.entity().getActiveMinutes()).isEqualTo(35);
    assertThat(result.entity().getDay()).isEqualTo(LocalDate.of(2026, 7, 23));
  }

  @Test
  void resolveSourceEnforcesManualAndHealthConnectRules() {
    assertThat(WellnessService.resolveSource(null, null)).isEqualTo(WellnessSource.MANUAL);
    assertThat(WellnessService.resolveSource(WellnessSource.MANUAL, null))
        .isEqualTo(WellnessSource.MANUAL);
    assertThat(WellnessService.resolveSource(WellnessSource.HEALTH_CONNECT, "uuid-123"))
        .isEqualTo(WellnessSource.HEALTH_CONNECT);
    assertThat(WellnessService.resolveSource(WellnessSource.HEALTH_CONNECT, "a".repeat(128)))
        .isEqualTo(WellnessSource.HEALTH_CONNECT);

    assertThatThrownBy(() -> WellnessService.resolveSource(null, "abc"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> WellnessService.resolveSource(WellnessSource.MANUAL, "abc"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> WellnessService.resolveSource(WellnessSource.HEALTH_CONNECT, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> WellnessService.resolveSource(WellnessSource.HEALTH_CONNECT, "   "))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> WellnessService.resolveSource(WellnessSource.HEALTH_CONNECT, "a".repeat(129)))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void upsertSleepRejectsInvalidIntervalAndQuality() {
    UUID userId = UUID.randomUUID();
    OffsetDateTime t = OffsetDateTime.parse("2026-07-22T07:00:00Z");

    assertThatThrownBy(() -> service.upsertSleep(userId, t, t, 80, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t, t.minusMinutes(1), 80, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t.minusMinutes(1441), t, 80, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t.minusHours(8), t, -1, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t.minusHours(8), t, 101, null, null))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void upsertActivityAndCreateMoodRejectOutOfRangeValues() {
    UUID userId = UUID.randomUUID();
    OffsetDateTime t = OffsetDateTime.parse("2026-07-22T12:00:00Z");

    assertThatThrownBy(() -> service.upsertActivity(userId, -1, 10, t, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertActivity(userId, 1_000_001, 10, t, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertActivity(userId, 1000, -5, t, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.createMood(userId, 0, "Bad", t))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.createMood(userId, 6, "Great", t))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void computeSleepDebtMinWorksFromSingleNightAndCapsOversleepPerNightAtZero() {
    assertThat(WellnessService.computeSleepDebtMin(List.of(), 480)).isNull();

    // Single short night yields immediate debt
    assertThat(
            WellnessService.computeSleepDebtMin(
                List.of(sleepNight("2026-07-21T23:00:00Z", "2026-07-22T06:00:00Z")), 480))
        .isEqualTo(60);

    // Single oversleep night caps at 0 (no negative debt)
    assertThat(
            WellnessService.computeSleepDebtMin(
                List.of(sleepNight("2026-07-21T22:00:00Z", "2026-07-22T07:30:00Z")), 480))
        .isEqualTo(0);

    // Rolling nights accumulate deficit per night; oversleep night contributes 0 rather than reducing debt
    assertThat(
            WellnessService.computeSleepDebtMin(
                List.of(
                    sleepNight("2026-07-20T23:00:00Z", "2026-07-21T06:00:00Z"), // 420 -> +60
                    sleepNight("2026-07-21T22:00:00Z", "2026-07-22T07:30:00Z"), // 570 -> +0
                    sleepNight("2026-07-22T23:30:00Z", "2026-07-23T06:30:00Z")), // 420 -> +60
                480))
        .isEqualTo(120);
  }

  @Test
  void computeScheduleScoreRequiresTwoNightsHandlesMidnightAndIgnoresDurationTarget() {
    ZoneId utc = ZoneOffset.UTC;
    assertThat(WellnessService.computeScheduleScore(List.of(), utc)).isNull();
    assertThat(
            WellnessService.computeScheduleScore(
                List.of(sleepNight("2026-07-21T23:00:00Z", "2026-07-22T07:00:00Z")), utc))
        .isNull();

    // Perfectly consistent short nights (5h each) score 100 — no duration penalty
    assertThat(
            WellnessService.computeScheduleScore(
                List.of(
                    sleepNight("2026-07-20T23:00:00Z", "2026-07-21T04:00:00Z"),
                    sleepNight("2026-07-21T23:00:00Z", "2026-07-22T04:00:00Z")),
                utc))
        .isEqualTo(100);

    // Midnight wrap-around: 23:50 -> 07:00 and 00:10 -> 07:00 (bedtime std = 10 min, wake std = 0 min, combined = 5 min)
    Integer wrapScore =
        WellnessService.computeScheduleScore(
            List.of(
                sleepNight("2026-07-20T23:50:00Z", "2026-07-21T07:00:00Z"),
                sleepNight("2026-07-22T00:10:00Z", "2026-07-22T07:00:00Z")),
            utc);
    assertThat(wrapScore).isEqualTo(96);

    // Highly irregular schedule (bedtime std = 120 min, wake std = 120 min) clamps at 0
    assertThat(
            WellnessService.computeScheduleScore(
                List.of(
                    sleepNight("2026-07-20T21:00:00Z", "2026-07-21T05:00:00Z"),
                    sleepNight("2026-07-22T01:00:00Z", "2026-07-22T09:00:00Z")),
                utc))
        .isEqualTo(0);

    // Opposite-clock times (12h apart) do not produce NaN or high scores
    assertThat(
            WellnessService.computeScheduleScore(
                List.of(
                    sleepNight("2026-07-20T00:00:00Z", "2026-07-20T08:00:00Z"),
                    sleepNight("2026-07-21T12:00:00Z", "2026-07-21T20:00:00Z")),
                utc))
        .isEqualTo(0);
  }

  @Test
  void summarizeUsesLongestSleepPerNightForDebtAndScheduleIgnoringNapsAndWindowBoundaries() {
    UUID userId = UUID.randomUUID();
    LocalDate targetDate = LocalDate.of(2026, 7, 22);
    SleepLog night1 = sleepNight("2026-07-20T23:00:00Z", "2026-07-21T06:00:00Z"); // 420m (debt 60)
    SleepLog night2Main = sleepNight("2026-07-21T23:00:00Z", "2026-07-22T06:00:00Z"); // 420m (debt 60)
    SleepLog night2Nap = sleepNight("2026-07-22T13:00:00Z", "2026-07-22T13:30:00Z"); // 30m nap
    when(sleepRepository.findByUserIdAndWakeDateBetweenOrderByWakeDateAscEndedAtDescCreatedAtDesc(
            userId, targetDate.minusDays(6), targetDate))
        .thenReturn(List.of(night1, night2Nap, night2Main));
    when(activityRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, targetDate))
        .thenReturn(List.of());
    when(moodRepository.findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(userId, targetDate))
        .thenReturn(List.of());

    WellnessService.WellnessSummary summary =
        service.summarize(userId, targetDate, ZoneOffset.UTC);

    assertThat(summary.sleepDebtMin()).isEqualTo(120);
    assertThat(summary.scheduleScore()).isEqualTo(100);
    assertThat(summary.sleep().sleepId()).isEqualTo(night2Nap.getId());
  }

  private SleepLog sleepNight(String startedIso, String endedIso) {
    Instant start = Instant.parse(startedIso);
    Instant end = Instant.parse(endedIso);
    SleepLog log = new SleepLog();
    log.setId(UUID.randomUUID());
    log.setStartedAt(start);
    log.setEndedAt(end);
    log.setDurationMin(WellnessService.computeDurationMin(start, end));
    log.setWakeDate(OffsetDateTime.parse(endedIso).toLocalDate());
    log.setCreatedAt(end);
    return log;
  }
}
