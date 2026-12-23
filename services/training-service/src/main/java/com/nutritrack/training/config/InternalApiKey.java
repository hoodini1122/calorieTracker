package com.nutritrack.training.config;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Constant-time check for {@code /internal/**}, which the gateway never routes. Fails closed when the configured key
 * is empty or missing.
 */
public final class InternalApiKey {

  private InternalApiKey() {}

  public static boolean matches(String configured, String presented) {
    if (configured == null || configured.isBlank() || presented == null) {
      return false;
    }
    return MessageDigest.isEqual(
        configured.getBytes(StandardCharsets.UTF_8), presented.getBytes(StandardCharsets.UTF_8));
  }
}
