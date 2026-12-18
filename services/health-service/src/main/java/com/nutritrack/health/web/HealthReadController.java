package com.nutritrack.health.web;

import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HealthReadRepository.ExerciseSessionRow;
import com.nutritrack.health.persistence.HealthReadRepository.HeartRateBucketRow;
import com.nutritrack.health.persistence.HealthReadRepository.SleepSessionRow;
import com.nutritrack.health.persistence.HealthReadRepository.SleepStageDetailRow;
import com.nutritrack.health.persistence.HealthReadRepository.VitalReadingRow;
import com.nutritrack.health.service.ErasureService;
import com.nutritrack.health.service.HealthReadService;
import com.nutritrack.health.service.HealthReadService.DailySeries;
import com.nutritrack.health.service.HealthReadService.LatestVitalItem;
import io.swagger.v3.oas.annotations.Operation;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/health")
public class HealthReadController {

  private final HealthReadService healthReadService;
  private final ErasureService erasureService;

  public HealthReadController(
      HealthReadService healthReadService, ErasureService erasureService) {
    this.healthReadService = healthReadService;
    this.erasureService = erasureService;
  }

  @GetMapping("/daily")
  @Operation(
      summary = "Daily metric summaries for a date range (at most 366 days)",
      description =
          "Metric names, not record types. Use these names in the metrics parameter (comma separated). "
              + "Record type to metric and unit: STEPS -> STEPS (steps); DISTANCE -> DISTANCE_M (metres); "
              + "ACTIVE_CALORIES -> ACTIVE_KCAL (kcal); SLEEP_SESSION -> SLEEP_MIN (minutes; the stage metrics "
              + "SLEEP_DEEP_MIN, SLEEP_REM_MIN, SLEEP_LIGHT_MIN, SLEEP_AWAKE_MIN are minutes from the sleep stages); "
              + "HEART_RATE -> HR (bpm); RESTING_HEART_RATE -> RESTING_HR (bpm); HRV_RMSSD -> HRV_RMSSD (ms); "
              + "OXYGEN_SATURATION -> SPO2 (%); RESPIRATORY_RATE -> RESP_RATE (breaths/min); "
              + "BODY_TEMPERATURE -> BODY_TEMP (degrees Celsius); BLOOD_PRESSURE -> BP_SYSTOLIC and BP_DIASTOLIC (mmHg). "
              + "A day with no data is null for that metric, never 0.")
  public DailySeries getDaily(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(value = "metrics", required = false) String metricsParam) {
    UUID userId = requireUserId(jwt);
    List<HealthMetric> metrics = parseMetrics(metricsParam);
    return healthReadService.getDaily(userId, from, to, metrics);
  }

  @GetMapping("/sleep")
  public List<SleepSessionRow> getSleep(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    UUID userId = requireUserId(jwt);
    return healthReadService.getSleepSessions(userId, from, to);
  }

  @GetMapping("/sleep/{id}/stages")
  @Operation(
      summary = "The stages of one sleep session",
      description =
          "Each stage has a start and end instant and a stage code: 1 awake, 4 light, 5 deep, 6 REM "
              + "(counted in the stage totals); 2 sleeping (unspecified) and 3 out of bed (stored, not counted).")
  public List<SleepStageDetailRow> getSleepStages(
      @AuthenticationPrincipal Jwt jwt, @PathVariable("id") long id) {
    UUID userId = requireUserId(jwt);
    return healthReadService.getSleepStages(userId, id);
  }

  @GetMapping("/heart-rate/intraday")
  public List<HeartRateBucketRow> getHeartRateIntraday(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("date") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      @RequestParam("zone") String zone,
      @RequestParam(value = "bucket", defaultValue = "PT5M") String bucket) {
    UUID userId = requireUserId(jwt);
    return healthReadService.getHeartRateIntraday(userId, date, zone, bucket);
  }

  @GetMapping("/vitals")
  public List<VitalReadingRow> getVitals(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("type") String type,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    UUID userId = requireUserId(jwt);
    HealthRecordType recordType = HealthRecordType.fromPath(type);
    return healthReadService.getVitals(userId, recordType, from, to);
  }

  @GetMapping("/vitals/latest")
  public List<LatestVitalItem> getLatestVitals(@AuthenticationPrincipal Jwt jwt) {
    UUID userId = requireUserId(jwt);
    return healthReadService.getLatestVitals(userId);
  }

  @GetMapping("/exercise")
  public List<ExerciseSessionRow> getExercise(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    UUID userId = requireUserId(jwt);
    return healthReadService.getExerciseSessions(userId, from, to);
  }

  @DeleteMapping("/data")
  public ResponseEntity<Void> deleteAllData(@AuthenticationPrincipal Jwt jwt) {
    UUID userId = requireUserId(jwt);
    erasureService.eraseUserData(userId);
    return ResponseEntity.noContent().build();
  }

  private static List<HealthMetric> parseMetrics(String raw) {
    if (raw == null || raw.isBlank()) {
      return List.of(HealthMetric.values());
    }
    return Arrays.stream(raw.split(","))
        .map(String::trim)
        .filter(s -> !s.isEmpty())
        .map(HealthMetric::fromQuery)
        .distinct()
        .toList();
  }

  private static UUID requireUserId(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
      throw new IllegalArgumentException("Missing JWT subject");
    }
    return UUID.fromString(jwt.getSubject());
  }
}
