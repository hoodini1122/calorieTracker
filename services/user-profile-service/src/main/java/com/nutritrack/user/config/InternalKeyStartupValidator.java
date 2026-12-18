package com.nutritrack.user.config;

import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.core.env.Environment;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * On Railway the internal key guards account deletion, so it must be set and must not be the dev default. Locally
 * the dev compose supplies one.
 */
@Component
public class InternalKeyStartupValidator {

  private final Environment environment;

  public InternalKeyStartupValidator(Environment environment) {
    this.environment = environment;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void validate() {
    String railway = environment.getProperty("RAILWAY_ENVIRONMENT");
    if (railway == null || railway.isBlank()) {
      return;
    }
    String key = environment.getProperty("nutritrack.user.internal-api-key");
    if (key == null || key.isBlank()) {
      throw new IllegalStateException("Railway deploy requires INTERNAL_API_KEY on user-profile-service");
    }
    if ("dev-internal-key".equals(key)) {
      throw new IllegalStateException("Railway deploy must not use the dev INTERNAL_API_KEY");
    }
  }
}
