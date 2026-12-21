package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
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
import com.nutritrack.health.persistence.HcRecordRepository;
import com.nutritrack.health.web.SyncBatchRequest.StaleItem;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Timestamp;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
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
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private HcRecordRepository hcRecordRepository;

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

  /** Claims for ids s-0..s-(n-1), each with a distinct stamp. */
  private static List<StaleItem> claims(int n) {
    List<StaleItem> out = new java.util.ArrayList<>();
    for (int i = 0; i < n; i++) {
      out.add(new StaleItem("s-" + i, Instant.parse("2026-12-01T09:00:00Z").plusSeconds(i)));
    }
    return out;
  }

  private void seedClaimRows(UUID user, int n) {
    for (int i = 0; i < n; i++) {
      jdbcClient
          .sql(
              "INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time, local_date, data_origin, last_modified, received_at) "
                  + "VALUES (:u, :id, 'STEPS', now() - interval '3 days', now() - interval '3 days' + interval '1 minute', CURRENT_DATE, 'x', :lm, now())")
          .param("u", user)
          .param("id", "s-" + i)
          .param("lm", Timestamp.from(Instant.parse("2026-12-01T09:00:00Z").plusSeconds(i)))
          .update();
    }
  }

  @Test
  void theClaimLookupAtTheCapResolvesInOneStatementAndMatchesEveryRow() {
    seedClaimRows(USER_A, 1000);

    List<String> matched = hcRecordRepository.findIdsMatchingClaims(USER_A, claims(1000));

    assertThat(matched).hasSize(1000);
  }

  @Test
  void theClaimLookupUsesAnIndexNotAScanOfTheTable() {
    // Enough rows that the planner has a real choice; the claim set is the cap.
    for (int i = 0; i < 3000; i++) {
      jdbcClient
          .sql(
              "INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time, local_date, data_origin, last_modified, received_at) "
                  + "VALUES (:u, :id, 'STEPS', now() - interval '3 days', now() - interval '3 days' + interval '1 minute', CURRENT_DATE, 'x', now(), now())")
          .param("u", USER_B)
          .param("id", "bulk-" + i)
          .update();
    }
    jdbcClient.sql("ANALYZE hc_record").update();
    List<StaleItem> claims = claims(1000);
    String plan =
        jdbcTemplate.execute(
            (ConnectionCallback<String>)
                con -> {
                  String[] ids = claims.stream().map(StaleItem::id).toArray(String[]::new);
                  Timestamp[] stamps =
                      claims.stream().map(c -> Timestamp.from(c.lastModified())).toArray(Timestamp[]::new);
                  try (PreparedStatement ps = con.prepareStatement("EXPLAIN " + HcRecordRepository.CLAIMS_SQL)) {
                    ps.setArray(1, con.createArrayOf("text", ids));
                    ps.setArray(2, con.createArrayOf("timestamptz", stamps));
                    ps.setObject(3, USER_A);
                    ps.setArray(4, con.createArrayOf("text", ids));
                    StringBuilder out = new StringBuilder();
                    try (ResultSet rs = ps.executeQuery()) {
                      while (rs.next()) {
                        out.append(rs.getString(1)).append('\n');
                      }
                    }
                    return out.toString();
                  }
                });
    assertThat(plan).contains("Index").contains("hc_record");
    assertThat(plan).as("no sequential scan of hc_record").doesNotContain("Seq Scan on hc_record");
  }

  @Test
  void aClaimSentToAnotherRecordTypeRemovesNothing() throws Exception {
    upsert("token-a", "s-typed", L0);

    // The row is a STEPS row. A claim for it, sent on the HEART_RATE endpoint, must not remove it.
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"staleIds\":[{\"id\":\"s-typed\",\"lastModified\":\"" + L0 + "\"}]}"))
        .andExpect(status().isOk());

    assertThat(rows(USER_A, "s-typed")).as("another type's row is not removed by a claim").isEqualTo(1);
  }

  @Test
  void aDeletionSentToAnotherRecordTypeRemovesNothing() throws Exception {
    upsert("token-a", "s-typed-del", L0);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[\"s-typed-del\"]}"))
        .andExpect(status().isOk());

    assertThat(rows(USER_A, "s-typed-del")).as("a deletion sent to another type removes nothing").isEqualTo(1);
  }

  @Test
  void aNulInAClaimIdIsRefusedWithItsReason() throws Exception {
    // JSON escape for NUL. Postgres cannot store NUL in text, so this guard is what turns the case into a 400.
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"staleIds\":[{\"id\":\"s\\u0000x\",\"lastModified\":\"" + L0 + "\"}]}"))
        .andExpect(status().isBadRequest())
        .andExpect(content().string(org.hamcrest.Matchers.containsString("NUL character is not allowed")));
  }

  @Test
  void postgresItselfRefusesNulSoTheAppCheckIsNotRedundant() {
    assertThatThrownBy(() -> jdbcClient.sql("SELECT CAST(:v AS text)").param("v", "a b").query(String.class).single())
        .isInstanceOf(org.springframework.dao.DataAccessException.class);
  }
}
