package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.config.HealthProperties;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Duration;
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
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM1ContractTest {

  @Autowired private MockMvc mockMvc;

  @Autowired private JdbcClient jdbcClient;

  @Autowired private HealthProperties healthProperties;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTables() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();
  }

  @Test
  void v1SchemaCreatesAllPlanTablesAndIndexes() {
    List<String> tables =
        jdbcClient
            .sql(
                """
                SELECT table_name
                FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_type = 'BASE TABLE'
                """)
            .query(String.class)
            .list();

    assertThat(tables)
        .contains(
            "hc_record",
            "hc_sleep_stage",
            "hc_heart_rate_sample",
            "health_daily_rollup",
            "hc_sync_state");

    List<String> indexes =
        jdbcClient
            .sql("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'")
            .query(String.class)
            .list();

    assertThat(indexes).contains("idx_hc_record_user_type_date");
  }

  @Test
  void hcRecordEnforcesUniqueUserAndRecordIdWhileIsolatingUsers() {
    UUID userA = UUID.fromString("00000000-0000-0000-0000-000000000301");
    UUID userB = UUID.fromString("00000000-0000-0000-0000-000000000302");
    Instant now = Instant.parse("2026-12-18T08:00:00Z");

    insertStepRecord(userA, "hc-dup-1", 1000, now);

    assertThatThrownBy(() -> insertStepRecord(userA, "hc-dup-1", 2000, now.plusSeconds(60)))
        .isInstanceOf(DuplicateKeyException.class);

    // Same hc_record_id for a different user must succeed.
    insertStepRecord(userB, "hc-dup-1", 3000, now);
    Integer count =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_record WHERE hc_record_id = 'hc-dup-1'")
            .query(Integer.class)
            .single();
    assertThat(count).isEqualTo(2);
  }

  @Test
  void hcRecordOnConflictUpdatesOnlyWhenIncomingLastModifiedIsNewer() {
    UUID userId = UUID.fromString("00000000-0000-0000-0000-000000000303");
    Instant t1 = Instant.parse("2026-12-18T08:00:00Z");
    Instant t2 = Instant.parse("2026-12-18T08:05:00Z");
    Instant t0 = Instant.parse("2026-12-18T07:55:00Z");

    upsertStepRecord(userId, "hc-lww-1", 100, t1);
    upsertStepRecord(userId, "hc-lww-1", 250, t2);
    upsertStepRecord(userId, "hc-lww-1", 999, t2); // equal last_modified -> no-op
    upsertStepRecord(userId, "hc-lww-1", 50, t0); // older last_modified -> no-op

    BigDecimal value =
        jdbcClient
            .sql(
                """
                SELECT value_a FROM hc_record
                WHERE user_id = :userId AND hc_record_id = 'hc-lww-1'
                """)
            .param("userId", userId)
            .query(BigDecimal.class)
            .single();
    assertThat(value).isEqualByComparingTo("250");
  }

  @Test
  void hcSleepStageCascadesWhenParentHcRecordIsDeleted() {
    UUID userId = UUID.fromString("00000000-0000-0000-0000-000000000304");
    Instant start = Instant.parse("2026-12-17T23:00:00Z");
    Instant end = Instant.parse("2026-12-18T07:00:00Z");

    Long recordPk =
        jdbcClient
            .sql(
                """
                INSERT INTO hc_record (
                  user_id, hc_record_id, record_type, start_time, end_time,
                  local_date, data_origin, last_modified, received_at
                ) VALUES (
                  :userId, 'sleep-1', 'SLEEP_SESSION', :start, :end,
                  :localDate, 'com.example.watch', :end, :end
                ) RETURNING id
                """)
            .param("userId", userId)
            .param("start", Timestamp.from(start))
            .param("end", Timestamp.from(end))
            .param("localDate", LocalDate.of(2026, 12, 18))
            .query(Long.class)
            .single();

    jdbcClient
        .sql(
            """
            INSERT INTO hc_sleep_stage (record_pk, start_time, end_time, stage)
            VALUES (:pk, :s1, :s2, 4), (:pk, :s2, :s3, 5)
            """)
        .param("pk", recordPk)
        .param("s1", Timestamp.from(start))
        .param("s2", Timestamp.from(start.plusSeconds(3600)))
        .param("s3", Timestamp.from(start.plusSeconds(7200)))
        .update();

    jdbcClient.sql("DELETE FROM hc_record WHERE id = :pk").param("pk", recordPk).update();

    Integer remainingStages =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_sleep_stage WHERE record_pk = :pk")
            .param("pk", recordPk)
            .query(Integer.class)
            .single();
    assertThat(remainingStages).isZero();
  }

  @Test
  void syncStatusScopesByCallerOrdersByRecordTypeAndHandlesNullLatestEndTime() throws Exception {
    UUID userA = UUID.fromString("00000000-0000-0000-0000-000000000305");
    UUID userB = UUID.fromString("00000000-0000-0000-0000-000000000306");
    Instant batchAt = Instant.parse("2026-12-18T09:00:00Z");
    Instant latestEnd = Instant.parse("2026-12-18T08:55:00Z");

    jdbcClient
        .sql(
            """
            INSERT INTO hc_sync_state (user_id, record_type, last_batch_at, latest_end_time, record_count)
            VALUES
              (:userA, 'STEPS', :batchAt, NULL, 12),
              (:userA, 'HEART_RATE', :batchAt, :latestEnd, 42),
              (:userB, 'SLEEP_SESSION', :batchAt, :latestEnd, 99)
            """)
        .param("userA", userA)
        .param("userB", userB)
        .param("batchAt", Timestamp.from(batchAt))
        .param("latestEnd", Timestamp.from(latestEnd))
        .update();

    Jwt jwt =
        Jwt.withTokenValue("user-a-token")
            .header("alg", "none")
            .subject(userA.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("user-a-token")).thenReturn(jwt);

    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer user-a-token"))
        .andExpect(status().isOk())
        .andExpect(
            content()
                .json(
                    """
                    [
                      {
                        "recordType": "HEART_RATE",
                        "lastBatchAt": "2026-12-18T09:00:00Z",
                        "latestEndTime": "2026-12-18T08:55:00Z",
                        "recordCount": 42
                      },
                      {
                        "recordType": "STEPS",
                        "lastBatchAt": "2026-12-18T09:00:00Z",
                        "latestEndTime": null,
                        "recordCount": 12
                      }
                    ]
                    """,
                    JsonCompareMode.STRICT));
  }

  @Test
  void securityRejectsInvalidTokenAndWildcardHealthPathsAndPermitsActuatorInfo() throws Exception {
    when(jwtDecoder.decode("invalid-token")).thenThrow(new BadJwtException("bad token"));

    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer invalid-token"))
        .andExpect(status().isUnauthorized());

    mockMvc.perform(post("/api/health/sync/STEPS")).andExpect(status().isUnauthorized());

    mockMvc.perform(get("/actuator/info")).andExpect(status().isOk());
  }

  @Test
  void healthPropertiesBindExpectedDefaultsFromApplicationYml() {
    assertThat(healthProperties.sync().maxItemsPerBatch()).isEqualTo(1000);
    assertThat(healthProperties.sync().maxSamplesPerBatch()).isEqualTo(20000);
    assertThat(healthProperties.sync().maxFutureSkew()).isEqualTo(Duration.ofHours(24));
    assertThat(healthProperties.retention().heartRateSamples()).isEqualTo(Duration.ofDays(90));
    assertThat(healthProperties.retention().cron()).isEqualTo("0 30 3 * * *");
  }

  private void insertStepRecord(UUID userId, String recordId, int steps, Instant lastModified) {
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (
              user_id, hc_record_id, record_type, start_time, end_time,
              local_date, value_a, data_origin, last_modified, received_at
            ) VALUES (
              :userId, :recordId, 'STEPS', :t, :t,
              :localDate, :val, 'com.example.phone', :t, :t
            )
            """)
        .param("userId", userId)
        .param("recordId", recordId)
        .param("t", Timestamp.from(lastModified))
        .param("localDate", LocalDate.of(2026, 12, 18))
        .param("val", steps)
        .update();
  }

  private void upsertStepRecord(UUID userId, String recordId, int steps, Instant lastModified) {
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (
              user_id, hc_record_id, record_type, start_time, end_time,
              local_date, value_a, data_origin, last_modified, received_at
            ) VALUES (
              :userId, :recordId, 'STEPS', :t, :t,
              :localDate, :val, 'com.example.phone', :t, :t
            )
            ON CONFLICT (user_id, hc_record_id) DO UPDATE SET
              value_a = EXCLUDED.value_a,
              last_modified = EXCLUDED.last_modified,
              received_at = EXCLUDED.received_at
            WHERE hc_record.last_modified < EXCLUDED.last_modified
            """)
        .param("userId", userId)
        .param("recordId", recordId)
        .param("t", Timestamp.from(lastModified))
        .param("localDate", LocalDate.of(2026, 12, 18))
        .param("val", steps)
        .update();
  }
}
