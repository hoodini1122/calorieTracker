package com.nutritrack.health.web;

import com.nutritrack.health.service.HealthV5ReadService;
import com.nutritrack.health.service.HealthV5ReadService.ActivityWindowResponse;
import com.nutritrack.health.service.HealthV5ReadService.SleepNightDetailResponse;
import com.nutritrack.health.service.HealthV5ReadService.SleepNightSummaryItem;
import com.nutritrack.health.service.HealthV5ReadService.VitalsOverviewResponse;
import com.nutritrack.health.service.StressCalculator.StressResponse;
import io.swagger.v3.oas.annotations.Operation;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/health")
public class HealthV5ReadController {

  private final HealthV5ReadService healthV5ReadService;

  public HealthV5ReadController(HealthV5ReadService healthV5ReadService) {
    this.healthV5ReadService = healthV5ReadService;
  }

  @GetMapping("/sleep/nights")
  @Operation(
      summary = "Resolved main sleep night per wake date (at most 92 days)",
      description =
          "One entry per date, oldest first. Picks the highest-duration data origin, joins fragments "
              + "up to 60 minutes apart, excludes naps, and tiles stages over [start, end).")
  public List<SleepNightSummaryItem> getSleepNights(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    UUID userId = requireUserId(jwt);
    return healthV5ReadService.getSleepNights(userId, from, to);
  }

  @GetMapping("/sleep/nights/{wakeDate}")
  @Operation(
      summary = "Full sleep night detail with tiled stages, 5 overnight vital series and movement",
      description =
          "Returns night: null with empty arrays and movement: null when no sleep session exists "
              + "for wakeDate. Vital stats use all deduplicated samples in [start, end]; returned "
              + "samples keep the first sample per 30-second bin from night start.")
  public SleepNightDetailResponse getSleepNightDetail(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("wakeDate") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate wakeDate) {
    UUID userId = requireUserId(jwt);
    return healthV5ReadService.getSleepNightDetail(userId, wakeDate);
  }

  @GetMapping("/vitals/overview")
  @Operation(
      summary = "Latest, morning and overnight sleep averages for the 5 v5 vitals over 1-31 days")
  public VitalsOverviewResponse getVitalsOverview(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("date") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      @RequestParam("zone") String zone,
      @RequestParam(value = "days", defaultValue = "7") int days) {
    UUID userId = requireUserId(jwt);
    return healthV5ReadService.getVitalsOverview(userId, date, zone, days);
  }

  @GetMapping("/stress")
  @Operation(
      summary = "Derived stress score (hrv-hr-v1) for awake and during-sleep windows",
      description =
          "Needs both HRV_RMSSD and HEART_RATE plus at least 3 qualifying baseline days from the "
              + "prior 14 days. Returns an explicit non-OK status with null scores otherwise.")
  public StressResponse getStress(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("date") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      @RequestParam("zone") String zone) {
    UUID userId = requireUserId(jwt);
    return healthV5ReadService.getStress(userId, date, zone);
  }

  @GetMapping("/activity/window")
  @Operation(
      summary = "Heart rate summary, prorated active energy and overlapping exercise sessions for a window",
      description = "from and to are UTC ISO-8601 instants with from < to and at most 24 hours apart.")
  public ActivityWindowResponse getActivityWindow(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("from") Instant from,
      @RequestParam("to") Instant to) {
    UUID userId = requireUserId(jwt);
    return healthV5ReadService.getActivityWindow(userId, from, to);
  }

  private static UUID requireUserId(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
      throw new IllegalArgumentException("Missing JWT subject");
    }
    return UUID.fromString(jwt.getSubject());
  }
}
