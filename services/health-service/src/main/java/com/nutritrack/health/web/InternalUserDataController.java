package com.nutritrack.health.web;

import com.nutritrack.health.config.InternalApiKey;
import com.nutritrack.health.service.ErasureService;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Internal, called by the account-deletion worker in user-profile-service. Not routed by the gateway. Reuses
 * {@link ErasureService#eraseUserData}, the same wipe as the public erase, with its per-user lock. Idempotent: a
 * user with no data is a 204.
 */
@RestController
@RequestMapping("/internal/users/{userId}")
public class InternalUserDataController {

  private final ErasureService erasure;
  private final String internalApiKey;

  public InternalUserDataController(
      ErasureService erasure, @Value("${nutritrack.internal.api-key:}") String internalApiKey) {
    this.erasure = erasure;
    this.internalApiKey = internalApiKey;
  }

  @DeleteMapping("/data")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void deleteUserData(
      @PathVariable("userId") UUID userId,
      @RequestHeader(value = "X-Internal-Api-Key", required = false) String presentedKey) {
    if (!InternalApiKey.matches(internalApiKey, presentedKey)) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid internal API key");
    }
    erasure.eraseUserData(userId);
  }
}
