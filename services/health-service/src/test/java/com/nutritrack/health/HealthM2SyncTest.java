package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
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
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM2SyncTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000401");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000402");

  @Autowired private MockMvc mockMvc;

  @Autowired private JdbcClient jdbcClient;

  @Autowired private ObjectMapper objectMapper;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTablesAndStubTokens() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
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

  @Test
  void insertThreeStepsRecordsStoresLocalDateUsingRecordOffset() throws Exception {
    // 2026-12-17T23:30:00Z at offset +02:00 (7200s) is 2026-12-18 01:30 local date.
    Instant base = Instant.now().minus(Duration.ofDays(2));
    Instant midnightCrossUtc =
        ZonedDateTime.of(LocalDate.now(ZoneOffset.UTC).minusDays(1), LocalTime.of(23, 30), ZoneOffset.UTC)
            .toInstant();
    LocalDate expectedCrossDate = midnightCrossUtc.atOffset(ZoneOffset.ofHours(2)).toLocalDate();
    LocalDate expectedBaseDate = base.atOffset(ZoneOffset.ofHours(-5)).toLocalDate();

    String body =
        """
        {
          "batchId": "11111111-1111-1111-1111-111111111111",
          "zone": "UTC",
          "upserts": [
            {
              "id": "step-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 7200,
              "endOffsetSec": 7200,
              "value": 1200
            },
            {
              "id": "step-2",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": -18000,
              "endOffsetSec": -18000,
              "value": 800
            },
            {
              "id": "step-3",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": -18000,
              "endOffsetSec": -18000,
              "value": 450
            }
          ],
          "deletions": []
        }
        """
            .formatted(
                midnightCrossUtc,
                midnightCrossUtc,
                midnightCrossUtc.plusSeconds(60),
                base,
                base,
                base.plusSeconds(60),
                base.plusSeconds(120),
                base.plusSeconds(120),
                base.plusSeconds(180));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(3))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(0));

    LocalDate step1Date =
        jdbcClient
            .sql("SELECT local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'step-1'")
            .param("u", USER_A)
            .query(LocalDate.class)
            .single();
    LocalDate step2Date =
        jdbcClient
            .sql("SELECT local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'step-2'")
            .param("u", USER_A)
            .query(LocalDate.class)
            .single();

    assertThat(step1Date).isEqualTo(expectedCrossDate);
    assertThat(step2Date).isEqualTo(expectedBaseDate);
  }

  @Test
  void resendingSameBatchIsIdempotentWithZeroInsertedOrUpdated() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(4));
    String body =
        """
        {
          "batchId": "22222222-2222-2222-2222-222222222222",
          "zone": "Europe/Amsterdam",
          "upserts": [
            {
              "id": "idem-1",
              "lastModified": "%s",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 3600,
              "endOffsetSec": 3600,
              "value": 500
            }
          ]
        }
        """
            .formatted(t, t, t.plusSeconds(60));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(1));

    Integer count =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_record WHERE user_id = :u AND hc_record_id = 'idem-1'")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(count).isEqualTo(1);
  }

  @Test
  void newerLastModifiedUpdatesOlderSkipsStale() throws Exception {
    Instant t1 = Instant.now().minus(Duration.ofHours(5));
    Instant t2 = t1.plusSeconds(300);
    Instant t0 = t1.minusSeconds(300);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("lww-1", t1, 100)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("lww-1", t2, 250)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("lww-1", t0, 50)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(1));

    BigDecimal stored =
        jdbcClient
            .sql("SELECT value_a FROM hc_record WHERE user_id = :u AND hc_record_id = 'lww-1'")
            .param("u", USER_A)
            .query(BigDecimal.class)
            .single();
    assertThat(stored).isEqualByComparingTo("250");
  }

  @Test
  void heartRateUpdateReplacesSamplesWithNewSet() throws Exception {
    Instant start = Instant.now().minus(Duration.ofHours(2));
    Instant end = start.plusSeconds(60);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("hr-1", start, start, end, 60, 72)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    assertThat(countSamples("hr-1")).isEqualTo(60);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("hr-1", start.plusSeconds(120), start, end, 30, 75)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(1));

    assertThat(countSamples("hr-1")).isEqualTo(30);
  }

  @Test
  void deletingHeartRateRemovesSamplesAndUnknownDeletionCountsAsDeletedUnknown() throws Exception {
    Instant start = Instant.now().minus(Duration.ofHours(2));
    Instant end = start.plusSeconds(60);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("hr-del", start, start, end, 10, 70)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    String deleteBody =
        """
        {
          "zone": "UTC",
          "upserts": [],
          "deletions": ["hr-del", "never-existed"]
        }
        """;

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(deleteBody))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1))
        .andExpect(jsonPath("$.deletedUnknown").value(1));

    Integer sampleCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(sampleCount).isZero();
  }

  @Test
  void sleepSessionUpdateReplacesStagesAndAttributesToWakeDate() throws Exception {
    // 23:00 -> 07:00 at offset +01:00 (3600s) => wake date is next day
    LocalDate startLocalDate = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant start = ZonedDateTime.of(startLocalDate, LocalTime.of(23, 0), ZoneOffset.ofHours(1)).toInstant();
    Instant end = start.plus(Duration.ofHours(8));
    LocalDate expectedWakeDate = startLocalDate.plusDays(1);

    String initial =
        sleepBatch(
            "sleep-1",
            end,
            start,
            end,
            3600,
            3600,
            List.of(
                new StageSpec(start, start.plusSeconds(3600), 4),
                new StageSpec(start.plusSeconds(3600), start.plusSeconds(7200), 5),
                new StageSpec(start.plusSeconds(7200), end, 6)));

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(initial))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    LocalDate storedDate =
        jdbcClient
            .sql("SELECT local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'sleep-1'")
            .param("u", USER_A)
            .query(LocalDate.class)
            .single();
    assertThat(storedDate).isEqualTo(expectedWakeDate);
    assertThat(countStages("sleep-1")).isEqualTo(3);

    String updated =
        sleepBatch(
            "sleep-1",
            end.plusSeconds(60),
            start,
            end,
            3600,
            3600,
            List.of(new StageSpec(start, end, 4)));

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(updated))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(1));

    assertThat(countStages("sleep-1")).isEqualTo(1);
  }

  @Test
  void nullOffsetFallsBackToBatchZoneAndInvalidZoneReturns400() throws Exception {
    Instant t =
        ZonedDateTime.of(LocalDate.now(ZoneOffset.UTC).minusDays(1), LocalTime.of(23, 30), ZoneOffset.UTC)
            .toInstant();
    LocalDate expectedAmsterdamDate = t.atZone(java.time.ZoneId.of("Europe/Amsterdam")).toLocalDate();

    String body =
        """
        {
          "zone": "Europe/Amsterdam",
          "upserts": [
            {
              "id": "zone-fallback-1",
              "lastModified": "%s",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": null,
              "endOffsetSec": null,
              "value": 300
            }
          ]
        }
        """
            .formatted(t, t, t.plusSeconds(60));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    LocalDate stored =
        jdbcClient
            .sql(
                "SELECT local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'zone-fallback-1'")
            .param("u", USER_A)
            .query(LocalDate.class)
            .single();
    assertThat(stored).isEqualTo(expectedAmsterdamDate);

    String badZoneBody = body.replace("Europe/Amsterdam", "Mars/Base");
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(badZoneBody))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());
  }

  @Test
  void exceedingBatchItemOrSampleCapsReturns413() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    List<String> deletions = new ArrayList<>(1001);
    for (int i = 0; i < 1001; i++) {
      deletions.add("del-" + i);
    }
    String tooManyItemsJson =
        objectMapper.writeValueAsString(
            new SimpleBatch("UTC", List.of(), deletions));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(tooManyItemsJson))
        .andExpect(status().isContentTooLarge());

    String tooManySamplesJson = heartRateBatch("hr-huge", t, t, t.plusSeconds(60), 20001, 70);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(tooManySamplesJson))
        .andExpect(status().isContentTooLarge());
  }

  @Test
  void outOfRangeBpmIsListedInRejectedWhileValidItemsAreStored() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "rhr-bad",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "value": 400
            },
            {
              "id": "rhr-good",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "value": 58
            }
          ]
        }
        """
            .formatted(t, t, t, t, t, t);

    mockMvc
        .perform(
            post("/api/health/sync/RESTING_HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.rejected.length()").value(1))
        .andExpect(jsonPath("$.rejected[0].id").value("rhr-bad"));

    Integer count =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_record WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(count).isEqualTo(1);
  }

  @Test
  void userACannotTouchUserBRowWithSameHcRecordId() throws Exception {
    Instant t1 = Instant.now().minus(Duration.ofHours(3));
    Instant t2 = t1.plusSeconds(300);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-b")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("shared-id", t1, 5000)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("shared-id", t2, 1200)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.updated").value(0));

    BigDecimal userBValue =
        jdbcClient
            .sql("SELECT value_a FROM hc_record WHERE user_id = :u AND hc_record_id = 'shared-id'")
            .param("u", USER_B)
            .query(BigDecimal.class)
            .single();
    assertThat(userBValue).isEqualByComparingTo("5000");
  }

  @Test
  void syncStateIsUpdatedAfterBatch() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(2));
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("state-1", t, 900)))
        .andExpect(status().isOk());

    Long recordCount =
        jdbcClient
            .sql(
                "SELECT record_count FROM hc_sync_state WHERE user_id = :u AND record_type = 'STEPS'")
            .param("u", USER_A)
            .query(Long.class)
            .single();
    assertThat(recordCount).isEqualTo(1L);
  }

  private int countSamples(String hcRecordId) {
    return jdbcClient
        .sql(
            """
            SELECT COUNT(*)
            FROM hc_heart_rate_sample s
            JOIN hc_record r ON r.id = s.record_pk
            WHERE r.user_id = :u AND r.hc_record_id = :id
            """)
        .param("u", USER_A)
        .param("id", hcRecordId)
        .query(Integer.class)
        .single();
  }

  private int countStages(String hcRecordId) {
    return jdbcClient
        .sql(
            """
            SELECT COUNT(*)
            FROM hc_sleep_stage st
            JOIN hc_record r ON r.id = st.record_pk
            WHERE r.user_id = :u AND r.hc_record_id = :id
            """)
        .param("u", USER_A)
        .param("id", hcRecordId)
        .query(Integer.class)
        .single();
  }

  private String singleStepBatch(String id, Instant lastModified, int steps) {
    Instant start = lastModified.minusSeconds(60);
    return """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "%s",
              "lastModified": "%s",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": %d
            }
          ]
        }
        """
        .formatted(id, lastModified, start, lastModified, steps);
  }

  private String heartRateBatch(
      String id, Instant lastModified, Instant start, Instant end, int sampleCount, int bpm) {
    StringBuilder samples = new StringBuilder();
    for (int i = 0; i < sampleCount; i++) {
      if (i > 0) {
        samples.append(',');
      }
      samples.append(
          """
          {"t":"%s","bpm":%d}
          """
              .formatted(start.plusMillis(i), bpm));
    }
    return """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "%s",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [%s]
            }
          ]
        }
        """
        .formatted(id, lastModified, start, end, samples);
  }

  private String sleepBatch(
      String id,
      Instant lastModified,
      Instant start,
      Instant end,
      int startOffsetSec,
      int endOffsetSec,
      List<StageSpec> stages) {
    StringBuilder stagesJson = new StringBuilder();
    for (int i = 0; i < stages.size(); i++) {
      if (i > 0) {
        stagesJson.append(',');
      }
      StageSpec s = stages.get(i);
      stagesJson.append(
          """
          {"start":"%s","end":"%s","stage":%d}
          """
              .formatted(s.start(), s.end(), s.stage()));
    }
    return """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "%s",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": %d,
              "endOffsetSec": %d,
              "stages": [%s]
            }
          ]
        }
        """
        .formatted(id, lastModified, start, end, startOffsetSec, endOffsetSec, stagesJson);
  }

  private record StageSpec(Instant start, Instant end, int stage) {}

  private record SimpleBatch(String zone, List<Object> upserts, List<String> deletions) {}
}
