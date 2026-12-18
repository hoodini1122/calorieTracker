package com.nutritrack.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.nutritrack.auth.token.RefreshTokenStore;
import com.nutritrack.auth.token.TokenService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/**
 * user-profile is unreachable. A refresh must fail closed with 503 and say nothing about the account, and it must not
 * spend the token: once user-profile is back, the same token still works.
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
class AuthRefreshUnreachableTest {

  @Autowired private MockMvc mockMvc;
  @Autowired private TokenService tokens;
  @Autowired private RefreshTokenStore store;

  @Test
  void refreshFailsClosedWithoutSpendingTheToken() throws Exception {
    UUID user = UUID.fromString("00000000-0000-0000-0000-0000000b0001");
    String refreshToken = tokens.issueTokens(user, "u@example.test", "USER").refreshToken();

    for (int attempt = 0; attempt < 2; attempt++) {
      var result =
          mockMvc
              .perform(
                  post("/api/auth/refresh")
                      .contentType("application/json")
                      .content("{\"refreshToken\":\"" + refreshToken + "\"}"))
              .andReturn();
      assertThat(result.getResponse().getStatus()).as("attempt " + attempt).isEqualTo(503);
      assertThat(result.getResponse().getContentAsString())
          .as("no account detail in the body")
          .doesNotContain(user.toString())
          .doesNotContain("u@example.test")
          .doesNotContain("accessToken");
    }

    // The guard failed before the token was consumed, so the token is still stored.
    assertThat(store.peek(refreshToken)).as("token kept while user-profile is down").isPresent();
  }
}
