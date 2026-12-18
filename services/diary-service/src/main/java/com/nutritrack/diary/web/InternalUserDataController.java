package com.nutritrack.diary.web;

import com.nutritrack.diary.config.InternalApiKey;
import com.nutritrack.diary.service.UserDataService;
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
 * Internal, called by the account-deletion worker in user-profile-service. Not routed by the gateway. Protected
 * by the internal API key, so it has no JWT (the worker has none). Idempotent: a second call returns 204.
 */
@RestController
@RequestMapping("/internal/users/{userId}")
public class InternalUserDataController {

  private final UserDataService userData;
  private final String internalApiKey;

  public InternalUserDataController(
      UserDataService userData, @Value("${nutritrack.internal.api-key:}") String internalApiKey) {
    this.userData = userData;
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
    userData.deleteAllForUser(userId);
  }
}
