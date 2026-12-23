package com.nutritrack.training.web;

import com.nutritrack.training.config.InternalApiKey;
import com.nutritrack.training.service.ErasureService;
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
 * Internal endpoint called by the account-deletion worker in user-profile-service. Not routed by the gateway.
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
