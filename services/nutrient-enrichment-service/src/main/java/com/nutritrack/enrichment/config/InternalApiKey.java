package com.nutritrack.enrichment.config;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * The check for internal endpoints, which the gateway never routes. The comparison is constant-time, and an empty
 * or missing configured key fails closed: nothing matches it.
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
