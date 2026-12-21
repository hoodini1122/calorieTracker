package com.nutritrack.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * Sign-in and refresh against a stand-in user-profile that answers upsert and the state check. Every token-minting path
 * is exercised over HTTP: the callback (dev login is the callback's dev code) and refresh.
 *
 * STUB ONLY: the user-profile here is a hand-written stub, so these tests show the mapping, not the deployed behaviour.
 * The deployed behaviour for the callback 409 is proven in the stack run; the refresh 409 is not reachable there.
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(
    properties = {
      "nutritrack.auth.mode=dev",
      "nutritrack.auth.internal-api-key=test-internal-key-0123456789",
      "nutritrack.auth.access-token-ttl=15m",
      "nutritrack.auth.refresh-token-ttl=1d",
      "nutritrack.auth.issuer=http://test"
    })
class AuthAccountDeletionTest {

  private static HttpServer userProfile;
  private static final AtomicReference<Integer> UPSERT_STATUS = new AtomicReference<>(200);
  private static final AtomicReference<String> UPSERT_BODY = new AtomicReference<>();
  private static final AtomicReference<Integer> STATE_STATUS = new AtomicReference<>(200);
  private static final AtomicReference<String> STATE_BODY = new AtomicReference<>();

  private static final String USER_ID = "00000000-0000-0000-0000-0000000a0001";
  private static final String ACTIVE_BODY = "{\"state\":\"ACTIVE\"}";
  private static final String PENDING_BODY = "{\"state\":\"PENDING\"}";

  @BeforeAll
  static void startUserProfile() throws IOException {
    userProfile = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    userProfile.createContext("/", AuthAccountDeletionTest::answer);
    userProfile.start();
  }

  @AfterAll
  static void stopUserProfile() {
    userProfile.stop(0);
  }

  @DynamicPropertySource
  static void userServiceUrl(DynamicPropertyRegistry registry) {
    registry.add(
        "nutritrack.auth.user-service-url", () -> "http://127.0.0.1:" + userProfile.getAddress().getPort());
  }

  private static void answer(HttpExchange exchange) throws IOException {
    boolean upsert = "POST".equals(exchange.getRequestMethod()) && exchange.getRequestURI().getPath().endsWith("/upsert");
    int status = upsert ? UPSERT_STATUS.get() : STATE_STATUS.get();
    String body = upsert ? UPSERT_BODY.get() : STATE_BODY.get();
    byte[] bytes = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().add("Content-Type", "application/json");
    exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
    if (bytes.length > 0) {
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(bytes);
      }
    }
    exchange.close();
  }

  @BeforeEach
  void defaults() {
    UPSERT_STATUS.set(200);
    UPSERT_BODY.set("{\"id\":\"" + USER_ID + "\",\"email\":\"a@example.test\",\"role\":\"USER\"}");
    STATE_STATUS.set(200);
    STATE_BODY.set(ACTIVE_BODY);
  }

  @Autowired private MockMvc mockMvc;

  private MvcResult callback(String devCode) throws Exception {
    return mockMvc
        .perform(
            post("/api/auth/google/callback")
                .contentType("application/json")
                .content("{\"code\":\"" + devCode + "\",\"redirectUri\":\"http://localhost/auth/callback\"}"))
        .andReturn();
  }

  private MvcResult refresh(String refreshToken) throws Exception {
    return mockMvc
        .perform(
            post("/api/auth/refresh").contentType("application/json").content("{\"refreshToken\":\"" + refreshToken + "\"}"))
        .andReturn();
  }

  private String signIn() throws Exception {
    MvcResult result = callback("dev:mapping-" + System.nanoTime());
    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    return JsonPath.read(result.getResponse().getContentAsString(), "$.refreshToken");
  }

  @Test
  void pendingSignInIsRefusedWithTheCodeAndIssuesNoTokens() throws Exception {
    UPSERT_STATUS.set(409);
    UPSERT_BODY.set("{\"code\":\"ACCOUNT_DELETION_PENDING\"}");

    MvcResult result = callback("dev:pending");

    assertThat(result.getResponse().getStatus()).isEqualTo(409);
    assertThat(result.getResponse().getContentAsString())
        .contains("ACCOUNT_DELETION_PENDING")
        .doesNotContain("accessToken")
        .doesNotContain("refreshToken")
        .doesNotContain("dev-pending");
    assertThat(result.getResponse().getHeader("Set-Cookie")).as("no refresh cookie").isNull();
  }

  /**
   * STUB ONLY. This is not integration proof. The stub stands in for user-profile, and in a real deployment the
   * synchronous revoke at deletion removes the refresh token first, so a client sees 401 here, not this 409. The 409
   * can only happen in the window before that revoke lands (see the report on M-D3). The stack run covers the real path.
   */
  @Test
  void stubOnly_refreshForAPendingAccountIsRefusedWithTheCodeAndTheTokenIsKept() throws Exception {
    String refreshToken = signIn();
    STATE_BODY.set(PENDING_BODY);

    MvcResult first = refresh(refreshToken);
    assertThat(first.getResponse().getStatus()).isEqualTo(409);
    assertThat(first.getResponse().getContentAsString()).contains("ACCOUNT_DELETION_PENDING").doesNotContain("accessToken");

    // The check ran before the token was spent, so the same refusal repeats and nothing was minted.
    MvcResult second = refresh(refreshToken);
    assertThat(second.getResponse().getStatus()).isEqualTo(409);
  }

  @Test
  void refreshForAnAccountThatNoLongerExistsIsUnauthorised() throws Exception {
    String refreshToken = signIn();
    STATE_STATUS.set(404);
    STATE_BODY.set("{\"error\":\"Unknown account\"}");

    MvcResult result = refresh(refreshToken);

    assertThat(result.getResponse().getStatus()).isEqualTo(401);
    assertThat(result.getResponse().getContentAsString()).doesNotContain("accessToken");
  }

  @Test
  void aCurrentAccountSignsInAndRefreshesAsBefore() throws Exception {
    String refreshToken = signIn();

    MvcResult result = refresh(refreshToken);

    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.accessToken")).isNotBlank();
    String rotated = JsonPath.read(result.getResponse().getContentAsString(), "$.refreshToken");
    assertThat(rotated).isNotEqualTo(refreshToken);
    // The old token is spent by the rotation.
    assertThat(refresh(refreshToken).getResponse().getStatus()).isEqualTo(401);
  }

  /** STUB ONLY: see stubOnly_refreshForAPendingAccountIsRefused... The real client sees 401 after the revoke. */
  @Test
  void stubOnly_theAccessTokenOfAPendingAccountIsNotExtendedByRefresh() throws Exception {
    String refreshToken = signIn();
    STATE_BODY.set(PENDING_BODY);

    MvcResult result = refresh(refreshToken);

    assertThat(result.getResponse().getContentAsString()).as("no new access token").doesNotContain("accessToken");
    mockMvc.perform(post("/api/auth/refresh").contentType("application/json")
            .content("{\"refreshToken\":\"" + refreshToken + "\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ACCOUNT_DELETION_PENDING"))
        .andExpect(header().doesNotExist("Set-Cookie"));
  }
}
