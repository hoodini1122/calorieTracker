package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.persistence.HealthReadRepository;
import com.nutritrack.health.service.RetentionJob;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3Test {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000501");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000502");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private ObjectMapper objectMapper;
  @Autowired private RetentionJob retentionJob;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTablesAndStubTokens() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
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
  void stepsFromTwoOriginsUsesMaxOriginRule() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant t1 = day.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(10, 0).toInstant(ZoneOffset.UTC);

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "phone-steps-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 8000
            },
            {
              "id": "watch-steps-1",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 7500
            }
          ],
          "deletions": []
        }
        """
            .formatted(t2, t1, t2, t2, t1, t2);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(2));

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(8000));
  }

  @Test
  void lateRecordFiveDaysAgoUpdatesRollup() throws Exception {
    LocalDate fiveDaysAgo = LocalDate.now(ZoneOffset.UTC).minusDays(5);
    Instant t1 = fiveDaysAgo.atTime(8, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = fiveDaysAgo.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t3 = fiveDaysAgo.atTime(18, 0).toInstant(ZoneOffset.UTC);
    Instant t4 = fiveDaysAgo.atTime(19, 0).toInstant(ZoneOffset.UTC);

    String batch1 =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "late-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 3000
            }
          ]
        }
        """
            .formatted(t2, t1, t2);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(batch1))
        .andExpect(status().isOk());

    String batch2 =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "late-2",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 2500
            }
          ]
        }
        """
            .formatted(t4, t3, t4);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(batch2))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.affectedDates[0]").value(fiveDaysAgo.toString()));

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", fiveDaysAgo.toString())
                .param("to", fiveDaysAgo.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(5500));
  }

  @Test
  void deletingOnlyRecordRemovesRollupRowAndReturnsNull() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    Instant t1 = day.atTime(12, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(12, 30).toInstant(ZoneOffset.UTC);

    String insertBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "only-step",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 1200
            }
          ]
        }
        """
            .formatted(t2, t1, t2);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(insertBody))
        .andExpect(status().isOk());

    String deleteBody =
        """
        {
          "zone": "UTC",
          "upserts": [],
          "deletions": ["only-step"]
        }
        """;

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(deleteBody))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1));

    Integer rollupCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM health_daily_rollup WHERE user_id = :u AND metric = 'STEPS'")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(rollupCount).isZero();

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS").isEmpty());
  }

  @Test
  void rangeBoundsEnforcedOnDailyAndSleep() throws Exception {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);

    // 366 days inclusive: 200
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", today.minusDays(365).toString())
                .param("to", today.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk());

    // 367 days inclusive: 400
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", today.minusDays(366).toString())
                .param("to", today.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isBadRequest());

    // 92 days inclusive: 200
    mockMvc
        .perform(
            get("/api/health/sleep")
                .header("Authorization", "Bearer token-a")
                .param("from", today.minusDays(91).toString())
                .param("to", today.toString()))
        .andExpect(status().isOk());

    // 93 days inclusive: 400
    mockMvc
        .perform(
            get("/api/health/sleep")
                .header("Authorization", "Bearer token-a")
                .param("from", today.minusDays(92).toString())
                .param("to", today.toString()))
        .andExpect(status().isBadRequest());
  }

  @Test
  void intradayPt5mBuckets1440SamplesInto288Buckets() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant start = day.atStartOfDay(ZoneOffset.UTC).toInstant();
    Instant end = start.plus(1439, ChronoUnit.MINUTES);

    StringBuilder samplesJson = new StringBuilder("[");
    for (int i = 0; i < 1440; i++) {
      if (i > 0) samplesJson.append(",");
      Instant sampleTime = start.plus(i, ChronoUnit.MINUTES);
      int bpm = 60 + (i % 5); // each 5-min bucket has 60, 61, 62, 63, 64 -> min 60, avg 62.00, max 64
      samplesJson.append("{\"t\":\"").append(sampleTime).append("\",\"bpm\":").append(bpm).append("}");
    }
    samplesJson.append("]");

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-full-day",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": %s
            }
          ]
        }
        """
            .formatted(end, start, end, samplesJson);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    String responseJson =
        mockMvc
            .perform(
                get("/api/health/heart-rate/intraday")
                    .header("Authorization", "Bearer token-a")
                    .param("date", day.toString())
                    .param("zone", "UTC")
                    .param("bucket", "PT5M"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();

    JsonNode buckets = objectMapper.readTree(responseJson);
    assertThat(buckets).hasSize(288);
    assertThat(buckets.get(0).get("min").asInt()).isEqualTo(60);
    assertThat(buckets.get(0).get("avg").asDouble()).isEqualTo(62.0);
    assertThat(buckets.get(0).get("max").asInt()).isEqualTo(64);
    assertThat(buckets.get(0).get("count").asInt()).isEqualTo(5);
  }

  @Test
  void vitalsWithHeartRateReturns400() throws Exception {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer token-a")
                .param("type", "HEART_RATE")
                .param("from", today.minusDays(7).toString())
                .param("to", today.toString()))
        .andExpect(status().isBadRequest());
  }

  @Test
  void sleepStagesForOtherUserReturns404() throws Exception {
    LocalDate wakeDay = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant sleepStart = wakeDay.minusDays(1).atTime(23, 0).toInstant(ZoneOffset.UTC);
    Instant sleepEnd = wakeDay.atTime(7, 0).toInstant(ZoneOffset.UTC);

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "sleep-user-a",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "stages": [
                { "start": "%s", "end": "%s", "stage": 5 }
              ]
            }
          ]
        }
        """
            .formatted(sleepEnd, sleepStart, sleepEnd, sleepStart, sleepStart.plus(2, ChronoUnit.HOURS));

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());

    String sleepList =
        mockMvc
            .perform(
                get("/api/health/sleep")
                    .header("Authorization", "Bearer token-a")
                    .param("from", wakeDay.toString())
                    .param("to", wakeDay.toString()))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();

    long sleepId = objectMapper.readTree(sleepList).get(0).get("id").asLong();

    // Owner gets 200
    mockMvc
        .perform(
            get("/api/health/sleep/" + sleepId + "/stages")
                .header("Authorization", "Bearer token-a"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].stage").value(5));

    // Other user gets 404 (not 403)
    mockMvc
        .perform(
            get("/api/health/sleep/" + sleepId + "/stages")
                .header("Authorization", "Bearer token-b"))
        .andExpect(status().isNotFound());
  }

  @Test
  void retentionJobDeletesOldHeartRateSamplesAndKeepsRollups() throws Exception {
    LocalDate oldDay = LocalDate.now(ZoneOffset.UTC).minusDays(95);
    Instant oldStart = oldDay.atTime(10, 0).toInstant(ZoneOffset.UTC);
    Instant oldEnd = oldStart.plus(5, ChronoUnit.MINUTES);

    LocalDate recentDay = LocalDate.now(ZoneOffset.UTC).minusDays(10);
    Instant recentStart = recentDay.atTime(10, 0).toInstant(ZoneOffset.UTC);
    Instant recentEnd = recentStart.plus(5, ChronoUnit.MINUTES);

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-old",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                { "t": "%s", "bpm": 68 }
              ]
            },
            {
              "id": "hr-recent",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                { "t": "%s", "bpm": 74 }
              ]
            }
          ]
        }
        """
            .formatted(oldEnd, oldStart, oldEnd, oldStart, recentEnd, recentStart, recentEnd, recentStart);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());

    RetentionJob.PurgeResult result = retentionJob.purgeExpiredHeartRateData();
    assertThat(result.lockAcquired()).isTrue();
    assertThat(result.samplesDeleted()).isEqualTo(1);
    assertThat(result.envelopesDeleted()).isEqualTo(1);

    Integer remainingSamples =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(remainingSamples).isEqualTo(1);

    // Rollup for oldDay is still kept
    Integer oldRollupCount =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM health_daily_rollup WHERE user_id = :u AND metric = 'HR' AND local_date = :d")
            .param("u", USER_A)
            .param("d", java.sql.Date.valueOf(oldDay))
            .query(Integer.class)
            .single();
    assertThat(oldRollupCount).isEqualTo(1);
  }

  private static final List<String> ERASURE_TABLES =
      List.of(
          "hc_record",
          "hc_heart_rate_sample",
          "hc_sleep_stage",
          "health_daily_rollup",
          "hc_device_daily_total",
          "hc_sync_state");

  @Test
  void deleteAllDataErasesCallerRowsAndLeavesOtherUserUntouched() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant t1 = day.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(9, 30).toInstant(ZoneOffset.UTC);
    Instant hrStart = day.atTime(10, 0).toInstant(ZoneOffset.UTC);
    Instant hrEnd = day.atTime(10, 5).toInstant(ZoneOffset.UTC);
    Instant sleepStart = day.minusDays(1).atTime(23, 0).toInstant(ZoneOffset.UTC);
    Instant sleepEnd = day.atTime(7, 0).toInstant(ZoneOffset.UTC);

    String stepsBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "s-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 4000
            }
          ],
          "dailyTotals": [
            { "date": "%s", "value": 4200 }
          ],
          "totalsReadAt": "%s"
        }
        """
            .formatted(t2, t1, t2, day, t2);

    String hrBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-erase",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                { "t": "%s", "bpm": 70 },
                { "t": "%s", "bpm": 72 }
              ]
            }
          ]
        }
        """
            .formatted(hrEnd, hrStart, hrEnd, hrStart, hrEnd);

    String sleepBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "sleep-erase",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "stages": [
                { "start": "%s", "end": "%s", "stage": 5 }
              ]
            }
          ]
        }
        """
            .formatted(
                sleepEnd, sleepStart, sleepEnd, sleepStart, sleepStart.plus(2, ChronoUnit.HOURS));

    for (String token : List.of("token-a", "token-b")) {
      postSync(token, "STEPS", stepsBody);
      postSync(token, "HEART_RATE", hrBody);
      postSync(token, "SLEEP_SESSION", sleepBody);
    }

    // Both users must hold rows in every table before the erasure, so the assertions below prove
    // deletion rather than absence.
    for (String table : ERASURE_TABLES) {
      assertThat(countRows(table, USER_A)).as("seeded A rows in " + table).isPositive();
      assertThat(countRows(table, USER_B)).as("seeded B rows in " + table).isPositive();
    }

    mockMvc
        .perform(delete("/api/health/data").header("Authorization", "Bearer token-a"))
        .andExpect(status().isNoContent());

    for (String table : ERASURE_TABLES) {
      assertThat(countRows(table, USER_A)).as("User A rows in " + table).isZero();
      assertThat(countRows(table, USER_B)).as("User B rows in " + table).isPositive();
    }
  }

  private void postSync(String token, String type, String body) throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/" + type)
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());
  }

  private int countRows(String table, UUID userId) {
    // hc_sleep_stage has no user_id; it is scoped through its envelope.
    String sql =
        "hc_sleep_stage".equals(table)
            ? "SELECT COUNT(*) FROM hc_sleep_stage s JOIN hc_record r ON r.id = s.record_pk"
                + " WHERE r.user_id = :u"
            : "SELECT COUNT(*) FROM " + table + " WHERE user_id = :u";
    return jdbcClient.sql(sql).param("u", userId).query(Integer.class).single();
  }

  @Test
  void intradayQueryExplainUsesHeartRateSamplePk() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant start = day.atStartOfDay(ZoneOffset.UTC).toInstant();
    Instant end = start.plus(100, ChronoUnit.MINUTES);

    StringBuilder samplesJson = new StringBuilder("[");
    for (int i = 0; i < 100; i++) {
      if (i > 0) samplesJson.append(",");
      samplesJson.append("{\"t\":\"").append(start.plus(i, ChronoUnit.MINUTES)).append("\",\"bpm\":70}");
    }
    samplesJson.append("]");

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-explain",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": %s
            }
          ]
        }
        """
            .formatted(end, start, end, samplesJson);

    postSync("token-a", "HEART_RATE", body);

    // Populate enough rows for another user so the planner prefers the PK index over Seq Scan
    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT :otherUser, CAST(:baseTime AS timestamptz) + (g * interval '1 minute'), 999999, 72
            FROM generate_series(1, 5000) AS g
            """)
        .param("otherUser", USER_B)
        .param("baseTime", Timestamp.from(start.minus(30, ChronoUnit.DAYS)))
        .update();

    jdbcClient.sql("ANALYZE hc_heart_rate_sample").update();

    // The production query itself, with its :bucket parameter bound, not a copy with a literal.
    List<String> planLines =
        jdbcClient
            .sql("EXPLAIN (FORMAT TEXT) " + HealthReadRepository.HEART_RATE_INTRADAY_SQL)
            .param("bucket", "PT5M")
            .param("startOfDay", Timestamp.from(start))
            .param("startOfNextDay", Timestamp.from(start.plus(1, ChronoUnit.DAYS)))
            .param("userId", USER_A)
            .query((rs, rowNum) -> rs.getString(1))
            .list();

    String fullPlan = String.join("\n", planLines);
    assertThat(fullPlan).contains("hc_heart_rate_sample_pkey");
    assertThat(fullPlan).doesNotContain("Seq Scan on hc_heart_rate_sample");
  }

  @Test
  void deviceDailyTotalWinsOverMaxOriginAndServesWithoutRawRecords() throws Exception {
    LocalDate dayWithRaw = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    LocalDate dayOnlyDeviceTotal = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant t1 = dayWithRaw.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = dayWithRaw.atTime(10, 0).toInstant(ZoneOffset.UTC);

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "phone-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 8000
            },
            {
              "id": "watch-1",
              "lastModified": "%s",
              "dataOrigin": "com.samsung.android.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 7500
            }
          ],
          "dailyTotals": [
            { "date": "%s", "value": 9200 },
            { "date": "%s", "value": 6500 }
          ],
          "totalsReadAt": "%s"
        }
        """
            .formatted(t2, t1, t2, t2, t1, t2, dayWithRaw, dayOnlyDeviceTotal, t2);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", dayWithRaw.toString())
                .param("to", dayOnlyDeviceTotal.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(9200))
        .andExpect(jsonPath("$.days[1].metrics.STEPS.sum").value(6500));
  }

  @Test
  void vitalsLatestAndExerciseEndpointsServeSyncedData() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant t1 = day.atTime(7, 30).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(8, 15).toInstant(ZoneOffset.UTC);

    String bpBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "bp-1",
              "lastModified": "%s",
              "dataOrigin": "com.omron.app",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "value": 120,
              "value2": 80,
              "subtype": 1,
              "location": 2
            }
          ]
        }
        """
            .formatted(t1, t1, t1);

    mockMvc
        .perform(
            post("/api/health/sync/BLOOD_PRESSURE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(bpBody))
        .andExpect(status().isOk());

    String exBody =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "ex-1",
              "lastModified": "%s",
              "dataOrigin": "com.google.android.apps.fitness",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "subtype": 56,
              "title": "Morning Run"
            }
          ]
        }
        """
            .formatted(t2, t1, t2);

    mockMvc
        .perform(
            post("/api/health/sync/EXERCISE_SESSION")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(exBody))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer token-a")
                .param("type", "BLOOD_PRESSURE")
                .param("from", day.toString())
                .param("to", day.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].value").value(120))
        .andExpect(jsonPath("$[0].value2").value(80));

    mockMvc
        .perform(get("/api/health/vitals/latest").header("Authorization", "Bearer token-a"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].recordType").value("BLOOD_PRESSURE"));

    mockMvc
        .perform(
            get("/api/health/exercise")
                .header("Authorization", "Bearer token-a")
                .param("from", day.toString())
                .param("to", day.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].title").value("Morning Run"))
        .andExpect(jsonPath("$[0].durationMinutes").value(45.0));
  }
}
