package com.nutritrack.diary.web;

import com.nutritrack.diary.domain.ActivityLog;
import com.nutritrack.diary.domain.MoodLog;
import com.nutritrack.diary.domain.SleepLog;
import com.nutritrack.diary.domain.WellnessSource;
import com.nutritrack.diary.service.DayBounds;
import com.nutritrack.diary.service.WellnessService;
import com.nutritrack.diary.service.WellnessService.UpsertResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WellnessController {

  private final WellnessService wellnessService;

  public WellnessController(WellnessService wellnessService) {
    this.wellnessService = wellnessService;
  }

  @PostMapping("/api/diary/sleep")
  public ResponseEntity<SleepLogResponse> createSleep(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateSleepRequest request) {
    UpsertResult<SleepLog> result =
        wellnessService.upsertSleep(
            UUID.fromString(jwt.getSubject()),
            request.startedAt(),
            request.endedAt(),
            request.qualityScore(),
            request.note(),
            request.source(),
            request.sourceId());
    HttpStatus status = result.created() ? HttpStatus.CREATED : HttpStatus.OK;
    return ResponseEntity.status(status).body(SleepLogResponse.from(result.entity()));
  }

  @GetMapping("/api/diary/sleep")
  public List<SleepLogResponse> listSleep(
      @AuthenticationPrincipal Jwt jwt, @RequestParam LocalDate date) {
    return wellnessService.listSleep(UUID.fromString(jwt.getSubject()), date).stream()
        .map(SleepLogResponse::from)
        .toList();
  }

  @DeleteMapping("/api/diary/sleep/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteSleep(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    wellnessService.deleteSleep(UUID.fromString(jwt.getSubject()), id);
  }

  @PostMapping("/api/diary/activity")
  public ResponseEntity<ActivityLogResponse> createActivity(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateActivityRequest request) {
    UpsertResult<ActivityLog> result =
        wellnessService.upsertActivity(
            UUID.fromString(jwt.getSubject()),
            request.steps(),
            request.activeMinutes(),
            request.loggedAt(),
            request.source(),
            request.sourceId());
    HttpStatus status = result.created() ? HttpStatus.CREATED : HttpStatus.OK;
    return ResponseEntity.status(status).body(ActivityLogResponse.from(result.entity()));
  }

  @GetMapping("/api/diary/activity")
  public List<ActivityLogResponse> listActivity(
      @AuthenticationPrincipal Jwt jwt, @RequestParam LocalDate date) {
    return wellnessService.listActivity(UUID.fromString(jwt.getSubject()), date).stream()
        .map(ActivityLogResponse::from)
        .toList();
  }

  @DeleteMapping("/api/diary/activity/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteActivity(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    wellnessService.deleteActivity(UUID.fromString(jwt.getSubject()), id);
  }

  @PostMapping("/api/diary/mood")
  @ResponseStatus(HttpStatus.CREATED)
  public MoodLogResponse createMood(
      @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateMoodRequest request) {
    MoodLog mood =
        wellnessService.createMood(
            UUID.fromString(jwt.getSubject()),
            request.score(),
            request.label(),
            request.loggedAt());
    return MoodLogResponse.from(mood);
  }

  @GetMapping("/api/diary/mood")
  public List<MoodLogResponse> listMood(
      @AuthenticationPrincipal Jwt jwt, @RequestParam LocalDate date) {
    return wellnessService.listMood(UUID.fromString(jwt.getSubject()), date).stream()
        .map(MoodLogResponse::from)
        .toList();
  }

  @DeleteMapping("/api/diary/mood/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteMood(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    wellnessService.deleteMood(UUID.fromString(jwt.getSubject()), id);
  }

  @GetMapping("/api/diary/wellness/summary")
  public WellnessService.WellnessSummary wellnessSummary(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam LocalDate date,
      @RequestParam(required = false) String zone) {
    return wellnessService.summarize(
        UUID.fromString(jwt.getSubject()), date, DayBounds.resolveZone(zone));
  }

  public record CreateSleepRequest(
      @NotNull OffsetDateTime startedAt,
      @NotNull OffsetDateTime endedAt,
      @Min(0) @Max(100) Integer qualityScore,
      String note,
      WellnessSource source,
      @Size(max = 128) String sourceId) {}

  public record SleepLogResponse(
      UUID id,
      Instant startedAt,
      Instant endedAt,
      int durationMin,
      Integer qualityScore,
      String note,
      LocalDate date,
      Instant createdAt,
      WellnessSource source,
      String sourceId) {
    static SleepLogResponse from(SleepLog sleep) {
      return new SleepLogResponse(
          sleep.getId(),
          sleep.getStartedAt(),
          sleep.getEndedAt(),
          sleep.getDurationMin(),
          sleep.getQualityScore(),
          sleep.getNote(),
          sleep.getWakeDate(),
          sleep.getCreatedAt(),
          sleep.getSource(),
          sleep.getSourceId());
    }
  }

  public record CreateActivityRequest(
      @NotNull @Min(0) @Max(1_000_000) Integer steps,
      @Min(0) Integer activeMinutes,
      OffsetDateTime loggedAt,
      WellnessSource source,
      @Size(max = 128) String sourceId) {}

  public record ActivityLogResponse(
      UUID id,
      int steps,
      Integer activeMinutes,
      LocalDate date,
      Instant loggedAt,
      Instant createdAt,
      WellnessSource source,
      String sourceId) {
    static ActivityLogResponse from(ActivityLog activity) {
      return new ActivityLogResponse(
          activity.getId(),
          activity.getSteps(),
          activity.getActiveMinutes(),
          activity.getDay(),
          activity.getLoggedAt(),
          activity.getCreatedAt(),
          activity.getSource(),
          activity.getSourceId());
    }
  }

  public record CreateMoodRequest(
      @NotNull @Min(1) @Max(5) Integer score, String label, OffsetDateTime loggedAt) {}

  public record MoodLogResponse(
      UUID id, int score, String label, LocalDate date, Instant loggedAt, Instant createdAt) {
    static MoodLogResponse from(MoodLog mood) {
      return new MoodLogResponse(
          mood.getId(),
          mood.getScore(),
          mood.getLabel(),
          mood.getDay(),
          mood.getLoggedAt(),
          mood.getCreatedAt());
    }
  }
}
