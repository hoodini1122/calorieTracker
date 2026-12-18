package com.nutritrack.diary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Account deletion, diary side: the internal endpoint deletes one user's entries and water rows, requires the
 * internal key, is idempotent, and is not a route the gateway forwards (the gateway test covers that).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.internal.api-key=test-internal-key-0123456789",
      "nutritrack.diary.food-service-url=http://localhost:8083",
      "nutritrack.diary.user-service-url=http://localhost:8082"
    })
class InternalUserDataDeleteTest {

  private static final String KEY = "test-internal-key-0123456789";
  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-00000000d001");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-00000000d002");
  private static final UUID UNKNOWN = UUID.fromString("00000000-0000-0000-0000-00000000dfff");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void clean() {
    jdbcClient.sql("DELETE FROM diary_entry_nutrient").update();
    jdbcClient.sql("DELETE FROM diary_entry").update();
    jdbcClient.sql("DELETE FROM water_intake").update();
    entry(USER_A);
    entry(USER_A);
    water(USER_A);
    entry(USER_B);
    water(USER_B);
  }

  private void entry(UUID user) {
    jdbcClient
        .sql(
            "INSERT INTO diary_entry (id, user_id, product_id, submission_id, product_name, brand, weight_g,"
                + " meal_type, consumed_at, created_at) VALUES (:id, :u, NULL, NULL, 'p', NULL, 100, 'BREAKFAST', :t, :t)")
        .param("id", UUID.randomUUID())
        .param("u", user)
        .param("t", Timestamp.from(Instant.parse("2026-12-17T08:00:00Z")))
        .update();
  }

  private void water(UUID user) {
    jdbcClient
        .sql("INSERT INTO water_intake (id, user_id, amount_ml, logged_at) VALUES (:id, :u, 250, :t)")
        .param("id", UUID.randomUUID())
        .param("u", user)
        .param("t", Timestamp.from(Instant.parse("2026-12-17T09:00:00Z")))
        .update();
  }

  private long count(String table, UUID user) {
    return jdbcClient
        .sql("SELECT COUNT(*) FROM " + table + " WHERE user_id = :u")
        .param("u", user)
        .query(Long.class)
        .single();
  }

  private void deleteAs(UUID user, String key) throws Exception {
    var request = delete("/internal/users/" + user + "/data");
    if (key != null) {
      request.header("X-Internal-Api-Key", key);
    }
    mockMvc.perform(request);
  }

  @Test
  void aKeyedDeleteRemovesOnlyThatUsersRows() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("diary_entry", USER_A)).isZero();
    assertThat(count("water_intake", USER_A)).isZero();
    assertThat(count("diary_entry", USER_B)).as("another user's entries").isEqualTo(1);
    assertThat(count("water_intake", USER_B)).as("another user's water").isEqualTo(1);
  }

  @Test
  void aSecondDeleteForTheSameUserIsASuccessfulNoOp() throws Exception {
    deleteAs(USER_A, KEY);
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("diary_entry", USER_A)).isZero();
    assertThat(count("diary_entry", USER_B)).isEqualTo(1);
  }

  @Test
  void aDeleteForAnUnknownUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(delete("/internal/users/" + UNKNOWN + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("diary_entry", USER_A)).isEqualTo(2);
    assertThat(count("diary_entry", USER_B)).isEqualTo(1);
  }

  @Test
  void aMissingKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data")).andExpect(status().isUnauthorized());

    assertThat(count("diary_entry", USER_A)).isEqualTo(2);
  }

  @Test
  void aWrongKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(
            delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", "not-the-key"))
        .andExpect(status().isUnauthorized());

    assertThat(count("diary_entry", USER_A)).isEqualTo(2);
  }

  @Test
  void aNearMissKeyIsRefused() throws Exception {
    mockMvc.perform(
            delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY + " "))
        .andExpect(status().isUnauthorized());

    assertThat(count("diary_entry", USER_A)).isEqualTo(2);
  }
}
