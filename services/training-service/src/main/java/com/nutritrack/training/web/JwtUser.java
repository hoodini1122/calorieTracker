package com.nutritrack.training.web;

import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

final class JwtUser {

  private JwtUser() {}

  static UUID requireUserId(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank()) {
      throw new IllegalArgumentException("Missing JWT subject");
    }
    return UUID.fromString(jwt.getSubject());
  }
}
