package com.nutritrack.food;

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
 * Account deletion, food side: the internal endpoint deletes one user's submissions, clears that user as a
 * reviewer, keeps every published product, requires the internal key, and is idempotent.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.internal.api-key=test-internal-key-0123456789",
      "nutritrack.food.cache.redis-enabled=false",
      "spring.batch.job.enabled=false",
      "spring.autoconfigure.exclude=org.springframework.boot.data.redis.autoconfigure.RedisAutoConfiguration,org.springframework.boot.data.redis.autoconfigure.RedisRepositoriesAutoConfiguration"
    })
class InternalUserDataDeleteTest {

  private static final String KEY = "test-internal-key-0123456789";
  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-00000000f001");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-00000000f002");
  private static final UUID UNKNOWN = UUID.fromString("00000000-0000-0000-0000-00000000ffff");
  private static final UUID PUBLISHED = UUID.fromString("00000000-0000-0000-0000-00000000aaaa");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void seed() {
    jdbcClient.sql("DELETE FROM product_submission").update();
    jdbcClient.sql("DELETE FROM product_nutrient").update();
    jdbcClient.sql("DELETE FROM product").update();
    jdbcClient
        .sql(
            "INSERT INTO product (id, source, name, brand) VALUES (:id, 'USER_SUBMISSION', 'Published bar', NULL)")
        .param("id", PUBLISHED)
        .update();
    submission(USER_A, "PENDING", null, PUBLISHED);
    submission(USER_A, "REJECTED", null, null);
    // B's submission, which A reviewed: the reviewer link must be cleared, the row kept.
    submission(USER_B, "APPROVED", USER_A, null);
  }

  private void submission(UUID submitter, String status, UUID reviewer, UUID published) {
    jdbcClient
        .sql(
            "INSERT INTO product_submission (id, submitter_user_id, status, name, nutrients, submitted_at,"
                + " reviewed_by, published_product_id) VALUES (:id, :s, :st, 'Thing', '[]', :t, :r, :p)")
        .param("id", UUID.randomUUID())
        .param("s", submitter)
        .param("st", status)
        .param("t", Timestamp.from(Instant.parse("2026-12-17T08:00:00Z")))
        .param("r", reviewer)
        .param("p", published)
        .update();
  }

  private long count(String sql, UUID user) {
    return jdbcClient.sql(sql).param("u", user).query(Long.class).single();
  }

  @Test
  void aKeyedDeleteRemovesOnlyThatUsersSubmissionsAndKeepsPublishedProducts() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_A)).isZero();
    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_B))
        .as("another user's submission").isEqualTo(1);
    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE reviewed_by = :u", USER_A))
        .as("reviewer link cleared").isZero();
    assertThat(jdbcClient.sql("SELECT COUNT(*) FROM product WHERE id = :id").param("id", PUBLISHED).query(Long.class).single())
        .as("published product kept").isEqualTo(1);
  }

  @Test
  void aSecondDeleteForTheSameUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_B)).isEqualTo(1);
  }

  @Test
  void aDeleteForAnUnknownUserIsASuccessfulNoOp() throws Exception {
    mockMvc.perform(delete("/internal/users/" + UNKNOWN + "/data").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNoContent());

    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_A)).isEqualTo(2);
  }

  @Test
  void aMissingKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data")).andExpect(status().isUnauthorized());

    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_A)).isEqualTo(2);
  }

  @Test
  void aWrongKeyIsRefusedAndDeletesNothing() throws Exception {
    mockMvc.perform(delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", "wrong"))
        .andExpect(status().isUnauthorized());

    assertThat(count("SELECT COUNT(*) FROM product_submission WHERE submitter_user_id = :u", USER_A)).isEqualTo(2);
  }
}
