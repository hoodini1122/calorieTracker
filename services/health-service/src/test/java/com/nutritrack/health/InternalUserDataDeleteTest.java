package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Account deletion, health side: the internal endpoint runs the same wipe as the public erase, for one user only.
 * It needs the internal key, not a JWT, and is idempotent. The gateway proof is in the gateway module.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.internal.api-key=test-internal-key-0123456789"
    })
class InternalUserDataDeleteTest {

  private static final String KEY = "test-internal-key-0123456789";
  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-00000000e001");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-00000000e002");
  private static final UUID UNKNOWN = UUID.fromString("00000000-0000-0000-0000-00000000efff");
  private static final List<String> USER_TABLES =
      List.of("hc_record", "hc_heart_rate_sample", "health_daily_rollup", "hc_device_daily_total", "hc_sync_state");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void seed() {
    for (String table : List.of("hc_heart_rate_sample", "hc_sleep_stage", "hc_record", "health_daily_rollup",
        "hc_device_daily_total", "hc_sync_state")) {
      jdbcClient.sql("DELETE FROM " + table).update();
    }
    seedUser(USER_A);
    seedUser(USER_B);
  }

  private void seedUser(UUID user) {
    Instant t = Instant.parse("2026-12-17T08:00:00Z");
    long recordPk =
        jdbcClient
            .sql(
                "INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time, local_date,"
                    + " data_origin, last_modified, received_at) VALUES (:u, :hid, 'HEART_RATE', :t, :t,"
                    + " :d, 'com.example', :t, :t) RETURNING id")
            .param("u", user)
            .param("hid", "hr-" + user)
            .param("t", Timestamp.from(t))
            .param("d", LocalDate.parse("2026-12-17"))
            .query(Long.class)
            .single();
    jdbcClient
        .sql("INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm) VALUES (:u, :t, :pk, 60)")
        .param("u", user)
        .param("t", Timestamp.from(t))
        .param("pk", recordPk)
        .update();
    jdbcClient
        .sql("INSERT INTO health_daily_rollup (user_id, metric, local_date, value_sum, value_count, updated_at)"
            + " VALUES (:u, 'HR', :d, 60, 1, :t)")
        .param("u", user)
        .param("d", LocalDate.parse("2026-12-17"))
        .param("t", Timestamp.from(t))
        .update();
    jdbcClient
        .sql("INSERT INTO hc_device_daily_total (user_id, metric, local_date, value_sum, updated_at, captured_at)"
            + " VALUES (:u, 'STEPS', :d, 5000, :t, :t)")
        .param("u", user)
        .param("d", LocalDate.parse("2026-12-17"))
        .param("t", Timestamp.from(t))
        .update();
    jdbcClient
        .sql("INSERT INTO hc_sync_state (user_id, record_type, last_batch_at, latest_end_time, record_count)"
            + " VALUES (:u, 'HEART_RATE', :t, :t, 1)")
        .param("u", user)
        .param("t", Timestamp.from(t))
        .update();
  }

  private long rows(String table, UUID user) {
    return jdbcClient
        .sql("SELECT COUNT(*) FROM " + table + " WHERE user_id = :u")
        .param("u", user)
        .query(Long.class)
        .single();
  }

  private void assertAllRows(UUID user, long expected) {
    for (String table : USER_TABLES) {
      assertThat(rows(table, user)).as(table + " for " + user).isEqualTo(expected);
    }
  }

  @Test
  void aKeyedDeleteWipesOnlyThatUsersHealthTables() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertAllRows(USER_A, 0);
    assertAllRows(USER_B, 1);
  }

  @Test
  void aSecondDeleteForTheSameUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertAllRows(USER_A, 0);
    assertAllRows(USER_B, 1);
  }

  @Test
  void aDeleteForAnUnknownUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(delete("/internal/users/" + UNKNOWN + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertAllRows(USER_A, 1);
    assertAllRows(USER_B, 1);
  }

  @Test
  void aMissingKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data")).andExpect(status().isUnauthorized());

    assertAllRows(USER_A, 1);
  }

  @Test
  void aWrongKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", "wrong"))
        .andExpect(status().isUnauthorized());

    assertAllRows(USER_A, 1);
  }

  @Test
  void theJwtAloneDoesNotAuthorizeAnInternalDelete() throws Exception {
    // A valid user JWT is not the internal credential. Without the key the endpoint still refuses.
    Jwt jwt =
        Jwt.withTokenValue("user-token")
            .header("alg", "none")
            .subject(USER_A.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("user-token")).thenReturn(jwt);

    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("Authorization", "Bearer user-token"))
        .andExpect(status().isUnauthorized());

    assertAllRows(USER_A, 1);
  }
}
