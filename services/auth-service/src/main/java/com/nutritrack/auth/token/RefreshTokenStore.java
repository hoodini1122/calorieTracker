package com.nutritrack.auth.token;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
public class RefreshTokenStore {

  private final Map<String, StoredRefreshToken> tokens = new ConcurrentHashMap<>();

  public void store(String token, UUID userId, String email, String role, Instant expiresAt) {
    tokens.put(token, new StoredRefreshToken(userId, email, role, expiresAt));
  }

  /** Looks a token up without removing it. Refresh uses this to check the account before it spends the token. */
  public Optional<StoredRefreshToken> peek(String token) {
    StoredRefreshToken stored = tokens.get(token);
    if (stored == null || stored.expiresAt().isBefore(Instant.now())) {
      return Optional.empty();
    }
    return Optional.of(stored);
  }

  public Optional<StoredRefreshToken> consume(String token) {
    StoredRefreshToken stored = tokens.remove(token);
    if (stored == null) {
      return Optional.empty();
    }
    if (stored.expiresAt().isBefore(Instant.now())) {
      return Optional.empty();
    }
    return Optional.of(stored);
  }

  public void revoke(String token) {
    tokens.remove(token);
  }

  /** Account deletion: removes every refresh token of the user. Returns how many were removed. */
  public int revokeAllForUser(UUID userId) {
    int before = tokens.size();
    tokens.values().removeIf(stored -> stored.userId().equals(userId));
    return before - tokens.size();
  }

  public record StoredRefreshToken(UUID userId, String email, String role, Instant expiresAt) {}
}
