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
            "Late wake",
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
            "Updated",
            WellnessSource.HEALTH_CONNECT,
            "hc-sleep-1");

    assertThat(result.created()).isFalse();
    assertThat(result.entity().getId()).isEqualTo(existingId);
    assertThat(result.entity().getDurationMin()).isEqualTo(510);
    assertThat(result.entity().getQualityScore()).isEqualTo(90);
    assertThat(result.entity().getNote()).isEqualTo("Updated");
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

    assertThatThrownBy(() -> service.upsertSleep(userId, t, t, 80, null, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> service.upsertSleep(userId, t, t.minusMinutes(1), 80, null, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> service.upsertSleep(userId, t.minusMinutes(1441), t, 80, null, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t.minusHours(8), t, -1, null, null, null))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> service.upsertSleep(userId, t.minusHours(8), t, 101, null, null, null))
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
}
