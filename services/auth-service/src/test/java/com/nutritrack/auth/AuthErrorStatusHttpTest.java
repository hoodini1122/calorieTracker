package com.nutritrack.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.TestPropertySource;

/**
 * Over a real socket, a 401 from auth stays a 401. MockMvc does not perform Spring Boot's error dispatch, so the
 * /error permit that real requests need is only visible here: without it every 401 reached the client as a 403.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(
    properties = {
      "nutritrack.auth.mode=dev",
      "nutritrack.auth.user-service-url=http://127.0.0.1:9",
      "nutritrack.auth.internal-api-key=test-internal-key-0123456789",
      "nutritrack.auth.access-token-ttl=15m",
      "nutritrack.auth.refresh-token-ttl=1d",
      "nutritrack.auth.issuer=http://test"
    })
class AuthErrorStatusHttpTest {

  @LocalServerPort private int port;

  @Test
  void anUnknownRefreshTokenIsAnUnauthorisedResponseNotAForbiddenOne() throws Exception {
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(URI.create("http://127.0.0.1:" + port + "/api/auth/refresh"))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString("{\"refreshToken\":\"no-such-token\"}"))
            .build();

    HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());

    assertThat(response.statusCode()).as("body=%s", response.body()).isEqualTo(401);
  }
}
