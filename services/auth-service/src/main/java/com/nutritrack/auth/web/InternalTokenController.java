package com.nutritrack.auth.web;

import com.nutritrack.auth.config.AuthProperties;
import com.nutritrack.auth.config.InternalApiKey;
import com.nutritrack.auth.token.RefreshTokenStore;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Internal, called by the account-deletion worker in user-profile-service. Not routed by the gateway. Removes every
 * refresh token of one user. Idempotent: a user with no tokens is a 204. Access tokens are stateless and expire
 * within their 15-minute lifetime; the worker's final sweep covers that window.
 */
@RestController
@RequestMapping("/internal/users/{userId}")
public class InternalTokenController {

  private final RefreshTokenStore refreshTokens;
  private final AuthProperties properties;

  public InternalTokenController(RefreshTokenStore refreshTokens, AuthProperties properties) {
    this.refreshTokens = refreshTokens;
    this.properties = properties;
  }

  @PostMapping("/revoke-tokens")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void revokeTokens(
      @PathVariable("userId") UUID userId,
      @RequestHeader(value = "X-Internal-Api-Key", required = false) String presentedKey) {
    if (!InternalApiKey.matches(properties.internalApiKey(), presentedKey)) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid internal API key");
    }
    refreshTokens.revokeAllForUser(userId);
  }
}
