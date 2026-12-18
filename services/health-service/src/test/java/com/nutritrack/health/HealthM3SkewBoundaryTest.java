package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Pins the server clock so the max-future-skew boundary (PT24H) is exact: a read time exactly
 * 24h ahead is accepted, and 1ms beyond it is rejected with 400.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import({PostgresTestContainerConfig.class, HealthM3SkewBoundaryTest.FixedClockConfig.class})
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3SkewBoundaryTest {

  static final Instant NOW = Instant.parse("2026-12-18T12:00:00Z");
  private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-000000000801");

  @TestConfiguration(proxyBeanMethods = false)
  static class FixedClockConfig {
    @Bean
    @Primary
    Clock fixedClock() {
      return Clock.fixed(NOW, ZoneOffset.UTC);
    }
  }

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void stubToken() {
    Jwt jwt =
        Jwt.withTokenValue("token-skew")
            .header("alg", "none")
            .subject(USER.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("token-skew")).thenReturn(jwt);
  }

  @Test
  void totalsReadAtExactlyMaxFutureSkewAhead_isAccepted() throws Exception {
    postWithReadAt(NOW.plus(24, ChronoUnit.HOURS)).andExpect(status().isOk());
  }

  @Test
  void totalsReadAtOneMillisecondBeyondMaxFutureSkew_isRejected() throws Exception {
    postWithReadAt(NOW.plus(24, ChronoUnit.HOURS).plusMillis(1))
        .andExpect(status().isBadRequest());
    assertThat(
            jdbcClient
                .sql("SELECT COUNT(*) FROM hc_device_daily_total WHERE user_id = :u")
                .param("u", USER)
                .query(Integer.class)
                .single())
        .isZero();
  }

  private org.springframework.test.web.servlet.ResultActions postWithReadAt(Instant readAt)
      throws Exception {
    return mockMvc.perform(
        post("/api/health/sync/STEPS")
            .header("Authorization", "Bearer token-skew")
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"2026-12-16","value":100}],
                 "totalsReadAt":"%s"}
                """
                    .formatted(readAt)));
  }
}
