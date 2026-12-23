package com.nutritrack.training.web;

import com.nutritrack.training.service.PlanService;
import com.nutritrack.training.service.PlanService.SavePlanResult;
import com.nutritrack.training.web.TrainingDtos.PlanDto;
import com.nutritrack.training.web.TrainingDtos.PlanSaveRequest;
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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/training/plans")
public class PlanController {

  private final PlanService planService;

  public PlanController(PlanService planService) {
    this.planService = planService;
  }

  @GetMapping
  public List<PlanDto> list(@AuthenticationPrincipal Jwt jwt) {
    return planService.listPlans(JwtUser.requireUserId(jwt));
  }

  @GetMapping("/{id}")
  public PlanDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    return planService.getPlan(JwtUser.requireUserId(jwt), id);
  }

  @PostMapping
  public ResponseEntity<PlanDto> create(
      @AuthenticationPrincipal Jwt jwt, @RequestBody PlanSaveRequest request) {
    SavePlanResult result = planService.createPlan(JwtUser.requireUserId(jwt), request);
    HttpStatus status = result.created() ? HttpStatus.CREATED : HttpStatus.OK;
    return ResponseEntity.status(status).body(result.plan());
  }

  @PutMapping("/{id}")
  public PlanDto update(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("id") UUID id,
      @RequestBody PlanSaveRequest request) {
    return planService.updatePlan(JwtUser.requireUserId(jwt), id, request);
  }

  @PostMapping("/{id}/activate")
  public PlanDto activate(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    return planService.activatePlan(JwtUser.requireUserId(jwt), id);
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    planService.deletePlan(JwtUser.requireUserId(jwt), id);
  }
}
