package com.nutritrack.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Mono;

/**
 * Proof that internal endpoints are not reachable through the gateway. The user-profile upstream is a counting stub:
 * a request that is routed to it increments the counter. Internal paths must leave the counter at 0.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class GatewayInternalRoutingTest {

  private static final AtomicInteger UPSTREAM_HITS = new AtomicInteger();
  private static HttpServer upstream;

  @BeforeAll
  static void startUpstream() throws IOException {
    upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    upstream.createContext(
        "/",
        exchange -> {
          UPSTREAM_HITS.incrementAndGet();
          byte[] body = "{}".getBytes();
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          exchange.sendResponseHeaders(200, body.length);
          exchange.getResponseBody().write(body);
          exchange.close();
        });
    upstream.start();
  }

  @AfterAll
  static void stopUpstream() {
    upstream.stop(0);
  }

  @DynamicPropertySource
  static void upstreamUrls(DynamicPropertyRegistry registry) {
    registry.add("USER_SERVICE_URL", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
    registry.add("spring.security.oauth2.resourceserver.jwt.jwk-set-uri", () -> "http://127.0.0.1:9/jwks");
  }

  @MockitoBean private ReactiveJwtDecoder jwtDecoder;

  @LocalServerPort private int port;

  private WebTestClient client() {
    return WebTestClient.bindToServer().baseUrl("http://127.0.0.1:" + port).build();
  }

  private void authenticateAs(String token) {
    Jwt jwt =
        Jwt.withTokenValue(token)
            .header("alg", "none")
            .subject("00000000-0000-0000-0000-00000000c001")
            .claim("roles", java.util.List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode(any())).thenReturn(Mono.just(jwt));
  }

  @Test
  void anonymousInternalUpsertIsRefusedAndNeverReachesUserProfile() {
    UPSTREAM_HITS.set(0);
    client()
        .delete()
        .uri("/api/users/internal/upsert")
        .exchange()
        .expectStatus()
        .isUnauthorized();
    assertThat(UPSTREAM_HITS.get()).isZero();
  }

  @Test
  void authenticatedInternalUpsertAnswers404AndNeverReachesUserProfile() {
    UPSTREAM_HITS.set(0);
    authenticateAs("token-a");
    client()
        .post()
        .uri("/api/users/internal/upsert")
        .header("Authorization", "Bearer token-a")
        .exchange()
        .expectStatus()
        .isNotFound();
    assertThat(UPSTREAM_HITS.get()).isZero();
  }

  @Test
  void authenticatedInternalDeleteAnswers404AndNeverReachesAnyService() {
    UPSTREAM_HITS.set(0);
    authenticateAs("token-b");
    client()
        .delete()
        .uri("/internal/users/00000000-0000-0000-0000-00000000c001/data")
        .header("Authorization", "Bearer token-b")
        .exchange()
        .expectStatus()
        .isNotFound();
    assertThat(UPSTREAM_HITS.get()).isZero();
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.ValueSource(
      strings = {
        "/api/users/%69nternal/upsert",
        "/api/users/%2569nternal/upsert",
        "/api/users/%2Finternal/upsert",
        "/api//internal/upsert",
        "/api/users/./internal/upsert",
        "/api/users/x/../internal/upsert",
        "/api/users/internal;jsessionid=1/upsert",
        "/api/users/internal./upsert",
        "/api/users/INTERNAL/upsert?x=1",
        "/internal/users/00000000-0000-0000-0000-00000000c001/data"
      })
  void encodedNormalisedAndCaseVariantsNeverReachAnUpstream(String path) {
    UPSTREAM_HITS.set(0);
    authenticateAs("token-variant");
    // 404 comes from InternalPathBlockFilter. 400 comes from the request firewall, which refuses encoded slashes,
    // double encoding, '//', '/./', '/../' and ';' before any route is matched. Both are refusals at the edge.
    var result =
        client()
            .method(org.springframework.http.HttpMethod.POST)
            .uri(java.net.URI.create("http://127.0.0.1:" + port + path))
            .header("Authorization", "Bearer token-variant")
            .exchange()
            .returnResult(String.class);
    int status = result.getStatus().value();
    System.out.println("VARIANT " + path + " -> " + status + " " + result.getResponseBody().blockFirst());
    assertThat(status).as("refused at the edge: " + path).isIn(400, 404);
    assertThat(UPSTREAM_HITS.get()).as("upstream hits for " + path).isZero();
  }

  @Test
  void aPublicUserRouteStillReachesUserProfile() {
    UPSTREAM_HITS.set(0);
    authenticateAs("token-c");
    client()
        .get()
        .uri("/api/users/me")
        .header("Authorization", "Bearer token-c")
        .exchange()
        .expectStatus()
        .isOk();
    assertThat(UPSTREAM_HITS.get()).as("control: a public route is proxied").isEqualTo(1);
  }
}
