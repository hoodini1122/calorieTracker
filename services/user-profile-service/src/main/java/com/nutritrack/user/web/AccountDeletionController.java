package com.nutritrack.user.web;

import com.nutritrack.user.config.UserProperties;
import com.nutritrack.user.domain.AccountDeletion;
import com.nutritrack.user.domain.AppUserRepository;
import com.nutritrack.user.service.AccountDeletionService;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
public class AccountDeletionController {

  private final AccountDeletionService service;
  private final AppUserRepository users;
  private final UserProperties userProperties;

  public AccountDeletionController(
      AccountDeletionService service, AppUserRepository users, UserProperties userProperties) {
    this.service = service;
    this.users = users;
    this.userProperties = userProperties;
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

  /**
   * Internal lock check for auth's refresh: ACTIVE or PENDING for a known account, 404 for an unknown one, 401 without the
   * shared key. Only the state is returned, never any profile field.
   */
  @GetMapping("/api/users/internal/accounts/{userId}/state")
  public AccountState state(
      @RequestHeader(value = "X-Internal-Api-Key", required = false) String presentedKey,
      @PathVariable UUID userId) {
    if (!com.nutritrack.user.config.InternalApiKey.matches(userProperties.internalApiKey(), presentedKey)) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid internal API key");
    }
    if (!users.existsById(userId)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown account");
    }
    return new AccountState(users.findDeletionRequestedAt(userId) == null ? "ACTIVE" : "PENDING");
  }

  public record AccountState(String state) {}

  public record ConfirmRequest(String confirm) {}

  public record DeletionResponse(String status, Instant requestedAt) {}
}
