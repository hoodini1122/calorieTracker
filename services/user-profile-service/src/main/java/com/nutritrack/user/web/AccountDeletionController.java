package com.nutritrack.user.web;

import com.nutritrack.user.domain.AccountDeletion;
import com.nutritrack.user.service.AccountDeletionService;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class AccountDeletionController {

  private final AccountDeletionService service;

  public AccountDeletionController(AccountDeletionService service) {
    this.service = service;
  }

  /**
   * Requests deletion. The body must be {"confirm":"DELETE"}; anything else is refused before any row is written. The
   * account is locked and the job recorded in one transaction; a repeat request returns the same body.
   */
  @DeleteMapping("/api/users/me")
  @ResponseStatus(HttpStatus.ACCEPTED)
  public DeletionResponse requestDeletion(
      @AuthenticationPrincipal Jwt jwt, @RequestBody(required = false) ConfirmRequest body) {
    if (body == null || !"DELETE".equals(body.confirm())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Send {\"confirm\":\"DELETE\"} to confirm");
    }
    UUID userId = UUID.fromString(jwt.getSubject());
    // Microsecond precision, as Postgres stores it, so the first response and every repeat are byte-identical.
    AccountDeletion job = service.request(userId, Instant.now().truncatedTo(ChronoUnit.MICROS));
    service.revokeRefreshTokensNow(userId);
    return new DeletionResponse("PENDING", job.getRequestedAt());
  }

  public record ConfirmRequest(String confirm) {}

  public record DeletionResponse(String status, Instant requestedAt) {}
}
