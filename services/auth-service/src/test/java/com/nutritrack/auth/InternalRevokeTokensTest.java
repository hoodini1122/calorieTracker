package com.nutritrack.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.auth.client.UserProfileClient;
import com.nutritrack.auth.token.RefreshTokenStore;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Account deletion, auth side: the internal endpoint removes every refresh token of one user, requires the internal
 * key, and is idempotent. A revoked refresh token cannot be used at /api/auth/refresh. (Auth has no database; its
 * token store is in memory, so these tests need no Postgres.)
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(
    properties = {
      "nutritrack.auth.mode=dev",
      "nutritrack.auth.user-service-url=http://127.0.0.1:9",
      "nutritrack.auth.internal-api-key=test-internal-key-0123456789",
      "nutritrack.auth.access-token-ttl=15m",
      "nutritrack.auth.refresh-token-ttl=1d",
      "nutritrack.auth.issuer=http://test"
    })
class InternalRevokeTokensTest {

  private static final String KEY = "test-internal-key-0123456789";
  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-00000000a001");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-00000000a002");
  private static final UUID UNKNOWN = UUID.fromString("00000000-0000-0000-0000-00000000afff");

  @Autowired private MockMvc mockMvc;
  @Autowired private RefreshTokenStore refreshTokens;

  @MockitoBean private UserProfileClient userProfileClient;

  @BeforeEach
  void seed() {
    refreshTokens.revokeAllForUser(USER_A);
    refreshTokens.revokeAllForUser(USER_B);
    Instant later = Instant.now().plusSeconds(3600);
    refreshTokens.store("a-token-1", USER_A, "a@example.com", "USER", later);
    refreshTokens.store("a-token-2", USER_A, "a@example.com", "USER", later);
    refreshTokens.store("b-token-1", USER_B, "b@example.com", "USER", later);
  }

  private void revoke(UUID user, String key) throws Exception {
    var request = post("/internal/users/" + user + "/revoke-tokens");
    if (key != null) {
      request.header("X-Internal-Api-Key", key);
    }
    mockMvc.perform(request);
  }

  private boolean stillValid(String token) {
    Optional<RefreshTokenStore.StoredRefreshToken> found = refreshTokens.consume(token);
    // consume() removes the token, so put a found one back to keep the fixture for the next assertion.
    found.ifPresent(stored -> refreshTokens.store(token, stored.userId(), stored.email(), stored.role(), stored.expiresAt()));
    return found.isPresent();
  }

  @Test
  void aKeyedRevokeRemovesOnlyThatUsersTokens() throws Exception {
    mockMvc.perform(post("/internal/users/" + USER_A + "/revoke-tokens").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(stillValid("a-token-1")).as("A's token is revoked").isFalse();
    assertThat(stillValid("a-token-2")).as("A's token is revoked").isFalse();
    assertThat(stillValid("b-token-1")).as("another user's token").isTrue();
  }

  @Test
  void aRevokedRefreshTokenCannotBeUsedToRefresh() throws Exception {
    mockMvc.perform(post("/internal/users/" + USER_A + "/revoke-tokens").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    mockMvc.perform(
            post("/api/auth/refresh")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"a-token-1\"}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void aSecondRevokeForTheSameUserIsASuccessfulNoOp() throws Exception {
    revoke(USER_A, KEY);
    mockMvc.perform(post("/internal/users/" + USER_A + "/revoke-tokens").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(stillValid("b-token-1")).isTrue();
  }

  @Test
  void aRevokeForAnUnknownUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(post("/internal/users/" + UNKNOWN + "/revoke-tokens").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(stillValid("a-token-1")).isTrue();
    assertThat(stillValid("b-token-1")).isTrue();
  }

  @Test
  void aMissingKeyIsRefusedAndRevokesNothing() throws Exception {
    mockMvc.perform(post("/internal/users/" + USER_A + "/revoke-tokens")).andExpect(status().isUnauthorized());

    assertThat(stillValid("a-token-1")).isTrue();
  }

  @Test
  void aWrongKeyIsRefusedAndRevokesNothing() throws Exception {
    mockMvc.perform(post("/internal/users/" + USER_A + "/revoke-tokens").header("X-Internal-Api-Key", "wrong"))
        .andExpect(status().isUnauthorized());

    assertThat(stillValid("a-token-1")).isTrue();
  }
}
