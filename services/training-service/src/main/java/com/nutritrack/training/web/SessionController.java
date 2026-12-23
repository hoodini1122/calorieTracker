package com.nutritrack.training.web;

import com.nutritrack.training.service.SessionService;
import com.nutritrack.training.service.SessionService.StartSessionResult;
import com.nutritrack.training.web.TrainingDtos.ActiveSessionResponse;
import com.nutritrack.training.web.TrainingDtos.FinishSessionRequest;
import com.nutritrack.training.web.TrainingDtos.SessionDto;
import com.nutritrack.training.web.TrainingDtos.SessionHistoryPageDto;
import com.nutritrack.training.web.TrainingDtos.StartSessionRequest;
import com.nutritrack.training.web.TrainingDtos.UpdateSessionRequest;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/training/sessions")
public class SessionController {

  private final SessionService sessionService;

  public SessionController(SessionService sessionService) {
    this.sessionService = sessionService;
  }

  @PostMapping
  public ResponseEntity<SessionDto> start(
      @AuthenticationPrincipal Jwt jwt, @RequestBody StartSessionRequest request) {
    StartSessionResult result = sessionService.startSession(JwtUser.requireUserId(jwt), request);
    HttpStatus status = result.created() ? HttpStatus.CREATED : HttpStatus.OK;
    return ResponseEntity.status(status).body(result.session());
  }

  @GetMapping("/active")
  public ActiveSessionResponse active(@AuthenticationPrincipal Jwt jwt) {
    return new ActiveSessionResponse(
        sessionService.getActiveSession(JwtUser.requireUserId(jwt)).orElse(null));
  }

  @GetMapping
  public SessionHistoryPageDto list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestParam(value = "from", required = false)
          @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
          LocalDate from,
      @RequestParam(value = "to", required = false)
          @DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
          LocalDate to,
      @RequestParam(value = "limit", defaultValue = "20") int limit,
      @RequestParam(value = "before", required = false) String before) {
    return sessionService.listFinishedSessions(
        JwtUser.requireUserId(jwt), from, to, limit, before);
  }

  @GetMapping("/{id}")
  public SessionDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    return sessionService.getSession(JwtUser.requireUserId(jwt), id);
  }

  @PutMapping("/{id}")
  public SessionDto update(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("id") UUID id,
      @RequestBody UpdateSessionRequest request) {
    return sessionService.updateSession(JwtUser.requireUserId(jwt), id, request);
  }

  @PostMapping("/{id}/finish")
  public SessionDto finish(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("id") UUID id,
      @RequestBody FinishSessionRequest request) {
    return sessionService.finishSession(JwtUser.requireUserId(jwt), id, request);
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") UUID id) {
    sessionService.deleteSession(JwtUser.requireUserId(jwt), id);
  }
}
