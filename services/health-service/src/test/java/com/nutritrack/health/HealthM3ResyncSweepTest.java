package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Resync sweep (staleIds): a claim removes a row only when the stored lastModified still equals the claimed
 * one, only for the user who sent it, and only within the batch's own transaction.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3ResyncSweepTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000801");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000802");
  private static final String L0 = "2026-12-01T09:00:00Z";
  private static final String L1 = "2026-12-02T09:00:00Z";

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanAndStubTokens() {
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();
    stubToken("token-a", USER_A);
    stubToken("token-b", USER_B);
  }

  private void stubToken(String tokenValue, UUID userId) {
    Jwt jwt =
        Jwt.withTokenValue(tokenValue)
            .header("alg", "none")
            .subject(userId.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode(tokenValue)).thenReturn(jwt);
  }

  private static String stepUpsert(String id, String lastModified) {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    return """
        {"id":"%s","lastModified":"%s","dataOrigin":"com.example",
         "start":"%sT10:00:00Z","end":"%sT10:01:00Z","startOffsetSec":0,"endOffsetSec":0,
         "value":100}
        """
        .formatted(id, lastModified, day, day);
  }

  private void upsert(String token, String id, String lastModified) throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[" + stepUpsert(id, lastModified) + "]}"))
        .andExpect(status().isOk());
  }

  private void sweep(String token, String claimsJson) throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[],\"staleIds\":[" + claimsJson + "]}"))
        .andExpect(status().isOk());
  }

  private long rows(UUID user, String id) {
    return jdbcClient
        .sql("SELECT COUNT(*) FROM hc_record WHERE user_id = :u AND hc_record_id = :id")
        .param("u", user)
        .param("id", id)
        .query(Long.class)
        .single();
  }

  @Test
  void aClaimWithTheStoredLastModifiedRemovesTheRow() throws Exception {
    upsert("token-a", "s-gone", L0);
    assertThat(rows(USER_A, "s-gone")).isEqualTo(1);

    sweep("token-a", "{\"id\":\"s-gone\",\"lastModified\":\"" + L0 + "\"}");

    assertThat(rows(USER_A, "s-gone")).isZero();
  }

  @Test
  void aClaimWithADifferentLastModifiedLeavesTheRowInPlace() throws Exception {
    upsert("token-a", "s-newer", L1);

    sweep("token-a", "{\"id\":\"s-newer\",\"lastModified\":\"" + L0 + "\"}");

    assertThat(rows(USER_A, "s-newer")).as("another write has since changed the row").isEqualTo(1);
  }

  @Test
  void aRowThatIsNotClaimedIsUntouched() throws Exception {
    upsert("token-a", "s-kept", L0);
    upsert("token-a", "s-gone", L0);

    sweep("token-a", "{\"id\":\"s-gone\",\"lastModified\":\"" + L0 + "\"}");

    assertThat(rows(USER_A, "s-gone")).isZero();
    assertThat(rows(USER_A, "s-kept")).as("not in the claims").isEqualTo(1);
  }

  @Test
  void anotherUsersRowWithTheSameIdIsUntouched() throws Exception {
    upsert("token-a", "s-shared", L0);
    upsert("token-b", "s-shared", L0);

    sweep("token-a", "{\"id\":\"s-shared\",\"lastModified\":\"" + L0 + "\"}");

    assertThat(rows(USER_A, "s-shared")).isZero();
    assertThat(rows(USER_B, "s-shared")).as("the other user's row").isEqualTo(1);
  }

  @Test
  void aRefusedBatchRemovesNothing() throws Exception {
    upsert("token-a", "s-gone", L0);
    String bad = "{\"id\":\"s-bad\",\"lastModified\":\"" + L0 + "\",\"dataOrigin\":\"x\"}";

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"zone\":\"UTC\",\"upserts\":[" + bad + "],\"staleIds\":[{\"id\":\"s-gone\",\"lastModified\":\""
                        + L0 + "\"}]}"))
        .andExpect(status().isBadRequest());

    assertThat(rows(USER_A, "s-gone")).as("nothing in a refused batch is applied").isEqualTo(1);
  }
}
