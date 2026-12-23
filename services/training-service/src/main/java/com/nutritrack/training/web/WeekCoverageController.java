package com.nutritrack.training.web;

import com.nutritrack.training.service.WeekCoverageService;
import com.nutritrack.training.web.TrainingDtos.CoverageDto;
import com.nutritrack.training.web.TrainingDtos.WeekSummaryDto;
import java.time.LocalDate;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/training")
public class WeekCoverageController {

  private final WeekCoverageService weekCoverageService;

  public WeekCoverageController(WeekCoverageService weekCoverageService) {
    this.weekCoverageService = weekCoverageService;
  }

  @GetMapping("/weeks")
  public List<WeekSummaryDto> weeks(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      @RequestParam(value = "count", defaultValue = "6") int count) {
    return weekCoverageService.getWeeks(JwtUser.requireUserId(jwt), to, count);
  }

  @GetMapping("/coverage")
  public CoverageDto coverage(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam("weekStart") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
          LocalDate weekStart) {
    return weekCoverageService.getCoverage(JwtUser.requireUserId(jwt), weekStart);
  }
}
