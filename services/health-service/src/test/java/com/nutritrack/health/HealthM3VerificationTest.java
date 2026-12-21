package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.config.HealthProperties;
import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HealthReadRepository;
import com.nutritrack.health.service.RetentionJob;
import com.zaxxer.hikari.HikariDataSource;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.springframework.jdbc.datasource.DelegatingDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3VerificationTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000701");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000702");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private TransactionTemplate transactionTemplate;
  @Autowired private DataSource dataSource;
  @Autowired private ObjectMapper objectMapper;
  @Autowired private HealthProperties healthProperties;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTablesAndStubTokens() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();

    stubToken("m3-token-a", USER_A);
    stubToken("m3-token-b", USER_B);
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

  // --- 2(d) Retention boundaries (89d stays, 91d goes, midnight exact, spanning envelope, >10k chunking, advisory lock) ---

  @Test
  void retentionBoundariesKeep89dAndExactCutoffMidnightWhileDeleting91dAndJustBeforeCutoff()
      throws Exception {
    Instant fixedNow = Instant.parse("2026-12-18T00:00:00Z");
    Instant exactCutoff = fixedNow.minus(Duration.ofDays(90)); // 2026-09-19T00:00:00Z

    Clock fixedClock = Clock.fixed(fixedNow, ZoneOffset.UTC);
    RetentionJob fixedRetentionJob =
        new RetentionJob(jdbcTemplate, transactionTemplate, healthProperties, fixedClock);

    // 1. 89 days old: must stay
    Instant t89Start = exactCutoff.plus(1, ChronoUnit.DAYS);
    Instant t89End = t89Start.plus(5, ChronoUnit.MINUTES);

    // 2. Exact 90d midnight (sample_time == cutoff): sample_time < cutoff is false -> must stay
    Instant t90ExactStart = exactCutoff;
    Instant t90ExactEnd = exactCutoff.plus(5, ChronoUnit.MINUTES);

    // 3. 90d + 1 microsecond old (2026-09-18T23:59:59.999999Z): < cutoff -> must be deleted
    Instant t90JustBefore = exactCutoff.minus(1, ChronoUnit.MICROS);
    Instant t90JustBeforeStart = exactCutoff.minus(5, ChronoUnit.MINUTES);

    // 4. 91 days old: must be deleted
    Instant t91Start = exactCutoff.minus(1, ChronoUnit.DAYS);
    Instant t91End = t91Start.plus(5, ChronoUnit.MINUTES);

    // 5. Envelope spanning exact cutoff: pre-cutoff sample deleted, post-cutoff sample & envelope stay
    Instant spanStart = exactCutoff.minus(10, ChronoUnit.MINUTES);
    Instant spanEnd = exactCutoff.plus(10, ChronoUnit.MINUTES);
    Instant spanBeforeSample = exactCutoff.minus(2, ChronoUnit.MINUTES);
    Instant spanAfterSample = exactCutoff.plus(2, ChronoUnit.MINUTES);

    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-89d",
              "lastModified": "%s",
              "dataOrigin": "com.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [{ "t": "%s", "bpm": 65 }]
            },
            {
              "id": "hr-90d-exact",
              "lastModified": "%s",
              "dataOrigin": "com.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [{ "t": "%s", "bpm": 66 }]
            },
            {
              "id": "hr-90d-1us",
              "lastModified": "%s",
              "dataOrigin": "com.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [{ "t": "%s", "bpm": 67 }]
            },
            {
              "id": "hr-91d",
              "lastModified": "%s",
              "dataOrigin": "com.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [{ "t": "%s", "bpm": 68 }]
            },
            {
              "id": "hr-span",
              "lastModified": "%s",
              "dataOrigin": "com.wear",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                { "t": "%s", "bpm": 69 },
                { "t": "%s", "bpm": 70 }
              ]
            }
          ]
        }
        """
            .formatted(
                t89End, t89Start, t89End, t89Start,
                t90ExactEnd, t90ExactStart, t90ExactEnd, t90ExactStart,
                t90JustBefore, t90JustBeforeStart, t90JustBefore, t90JustBefore,
                t91End, t91Start, t91End, t91Start,
                spanEnd, spanStart, spanEnd, spanBeforeSample, spanAfterSample);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(5));

    RetentionJob.PurgeResult result = fixedRetentionJob.purgeExpiredHeartRateData();
    assertThat(result.lockAcquired()).isTrue();
    // Deleted samples: hr-90d-1us (1) + hr-91d (1) + spanBeforeSample (1) = 3
    assertThat(result.samplesDeleted()).isEqualTo(3);
    // Deleted envelopes: hr-90d-1us (end < cutoff) + hr-91d (end < cutoff) = 2; hr-span end > cutoff so stays
    assertThat(result.envelopesDeleted()).isEqualTo(2);

    List<Integer> remainingBpms =
        jdbcClient
            .sql("SELECT bpm FROM hc_heart_rate_sample WHERE user_id = :u ORDER BY bpm ASC")
            .param("u", USER_A)
            .query(Integer.class)
            .list();
    assertThat(remainingBpms).containsExactly(65, 66, 70);

    List<String> remainingRecordIds =
        jdbcClient
            .sql(
                "SELECT hc_record_id FROM hc_record WHERE user_id = :u AND record_type = 'HEART_RATE' ORDER BY hc_record_id")
            .param("u", USER_A)
            .query(String.class)
            .list();
    assertThat(remainingRecordIds).containsExactly("hr-89d", "hr-90d-exact", "hr-span");

    // All HR daily rollups (2026-09-18, 2026-09-19, 2026-09-20) must be preserved
    Integer rollupCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM health_daily_rollup WHERE user_id = :u AND metric = 'HR'")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(rollupCount).isEqualTo(3);

    // Zero orphan samples
    Integer orphanSamples =
        jdbcClient
            .sql(
                """
                SELECT COUNT(*) FROM hc_heart_rate_sample s
                LEFT JOIN hc_record r ON r.id = s.record_pk
                WHERE r.id IS NULL
                """)
            .query(Integer.class)
            .single();
    assertThat(orphanSamples).isZero();
  }

  @Test
  void retentionJobSkipsWhenAdvisoryLockHeldAndDeletesAcrossMultiple10kChunks() {
    Instant now = Instant.now();
    Instant expired = now.minus(Duration.ofDays(120));

    // Seed 10,005 expired samples (> CHUNK_SIZE 10,000) and 2 fresh samples
    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT :u, CAST(:base AS timestamptz) + (g * interval '1 second'), 12345, 70
            FROM generate_series(1, 10005) AS g
            """)
        .param("u", USER_A)
        .param("base", Timestamp.from(expired))
        .update();

    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            VALUES (:u, :fresh1, 12346, 75), (:u, :fresh2, 12346, 76)
            """)
        .param("u", USER_A)
        .param("fresh1", Timestamp.from(now.minus(Duration.ofDays(5))))
        .param("fresh2", Timestamp.from(now.minus(Duration.ofDays(4))))
        .update();

    // Count how many pooled connections the job takes: the lock and every chunk must share one.
    CountingDataSource countingDataSource = new CountingDataSource(dataSource);
    RetentionJob job =
        new RetentionJob(
            new JdbcTemplate(countingDataSource),
            transactionTemplate,
            healthProperties,
            Clock.fixed(now, ZoneOffset.UTC));

    // Hold the same advisory lock on another connection -> job must skip without deleting
    try (Connection con = dataSource.getConnection()) {
      try (PreparedStatement lock = con.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
        lock.setLong(1, 0x4E54_4843_5245_5401L);
        try (ResultSet rs = lock.executeQuery()) {
          assertThat(rs.next() && rs.getBoolean(1)).isTrue();
        }
      }
      try {
        RetentionJob.PurgeResult skipped = job.purgeExpiredHeartRateData();
        assertThat(skipped.lockAcquired()).isFalse();
        assertThat(skipped.samplesDeleted()).isZero();
        assertThat(skipped.envelopesDeleted()).isZero();
      } finally {
        try (PreparedStatement unlock = con.prepareStatement("SELECT pg_advisory_unlock(?)")) {
          unlock.setLong(1, 0x4E54_4843_5245_5401L);
          unlock.execute();
        }
      }
    } catch (Exception e) {
      throw new RuntimeException(e);
    }

    // Lock released -> multi-chunk delete removes all 10,005 expired samples and leaves 2 fresh ones
    RetentionJob.PurgeResult purged = job.purgeExpiredHeartRateData();
    assertThat(purged.lockAcquired()).isTrue();
    assertThat(purged.samplesDeleted()).isEqualTo(10_005);
    assertThat(countingDataSource.connections.get())
        .as("one connection for the skip, one for the whole multi-chunk purge")
        .isEqualTo(2);

    Integer remaining =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(remaining).isEqualTo(2);
  }

  // --- 3. Delete paths & orphans: partly-populated day, all tables, two users interleaved, idempotent 2nd delete ---

  @Test
  void partialDayDeletionRemovesOnlyDeletedMetricAndLeavesOtherMetricsAndCrossTypeRecordsIntact()
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    Instant t1 = day.atTime(8, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(8, 30).toInstant(ZoneOffset.UTC);

    // Sync STEPS + HEART_RATE + SLEEP_SESSION on the same day
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "part-step-1",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "value": 3200
                      }]
                    }
                    """
                        .formatted(t2, t1, t2)))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "part-hr-1",
                        "lastModified": "%s",
                        "dataOrigin": "com.wear",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "samples": [{ "t": "%s", "bpm": 72 }]
                      }]
                    }
                    """
                        .formatted(t2, t1, t2, t1)))
        .andExpect(status().isOk());

    // Attempting to delete STEPS id via HEART_RATE endpoint must NOT delete the STEPS record
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    { "zone": "UTC", "upserts": [], "deletions": ["part-step-1"] }
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(0))
        .andExpect(jsonPath("$.deletedUnknown").value(1));

    // Delete STEPS via STEPS endpoint -> STEPS rollup becomes JSON null, HR stays
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    { "zone": "UTC", "upserts": [], "deletions": ["part-step-1"] }
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1));

    String dailyJson =
        mockMvc
            .perform(
                get("/api/health/daily")
                    .header("Authorization", "Bearer m3-token-a")
                    .param("from", day.toString())
                    .param("to", day.toString())
                    .param("metrics", "STEPS,HR"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();

    JsonNode metricsNode = objectMapper.readTree(dailyJson).get("days").get(0).get("metrics");
    assertThat(metricsNode.get("STEPS").isNull()).isTrue();
    assertThat(metricsNode.get("HR").get("sum").asInt()).isEqualTo(72);
  }

  @Test
  void deletingHeartRateEnvelopeWithNonUtcOffsetInUtcBatchCleansAllAffectedDayRollups()
      throws Exception {
    // Reproduces potential stale HR rollup if envelope start & end cross UTC midnight due to startOffsetSec
    LocalDate startLocalDay = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    LocalDate nextLocalDay = startLocalDay.plusDays(1);
    Instant start = startLocalDay.atTime(22, 0).toInstant(ZoneOffset.UTC);
    Instant end = startLocalDay.atTime(23, 30).toInstant(ZoneOffset.UTC);
    Instant sampleAfterLocalMidnight = startLocalDay.atTime(23, 15).toInstant(ZoneOffset.UTC);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "hr-offset-span",
                        "lastModified": "%s",
                        "dataOrigin": "com.wear",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 3600,
                        "endOffsetSec": 3600,
                        "samples": [{ "t": "%s", "bpm": 88 }]
                      }]
                    }
                    """
                        .formatted(end, start, end, sampleAfterLocalMidnight)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    // Delete the envelope using UTC batch zone
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    { "zone": "UTC", "upserts": [], "deletions": ["hr-offset-span"] }
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1));

    Integer remainingHrRollups =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM health_daily_rollup WHERE user_id = :u AND metric = 'HR' AND local_date IN (:d1, :d2)")
            .param("u", USER_A)
            .param("d1", java.sql.Date.valueOf(startLocalDay))
            .param("d2", java.sql.Date.valueOf(nextLocalDay))
            .query(Integer.class)
            .single();
    assertThat(remainingHrRollups)
        .as("No orphaned HR rollup rows should remain after deleting envelope")
        .isZero();
  }

  @Test
  void erasureDeletesAllSixTablesForCallerInterleavedWithSecondUserAndIsIdempotent()
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    seedFullDataSetForUser("m3-token-a", day, "a");
    seedFullDataSetForUser("m3-token-b", day, "b");

    // Verify User B counts before erasure
    int bRecordsBefore = countUserRows("hc_record", USER_B);
    int bSamplesBefore = countUserRows("hc_heart_rate_sample", USER_B);
    int bStagesBefore = countUserSleepStages(USER_B);
    int bRollupsBefore = countUserRows("health_daily_rollup", USER_B);
    int bDailyTotalsBefore = countUserRows("hc_device_daily_total", USER_B);
    int bSyncStateBefore = countUserRows("hc_sync_state", USER_B);

    assertThat(bRecordsBefore).isEqualTo(5);
    assertThat(bSamplesBefore).isEqualTo(2);
    assertThat(bStagesBefore).isEqualTo(2);
    assertThat(bRollupsBefore).isGreaterThan(0);
    assertThat(bDailyTotalsBefore).isEqualTo(1);
    assertThat(bSyncStateBefore).isEqualTo(5);

    // First DELETE -> 204
    mockMvc
        .perform(delete("/api/health/data").header("Authorization", "Bearer m3-token-a"))
        .andExpect(status().isNoContent());

    assertThat(countUserRows("hc_record", USER_A)).isZero();
    assertThat(countUserRows("hc_heart_rate_sample", USER_A)).isZero();
    assertThat(countUserSleepStages(USER_A)).isZero();
    assertThat(countUserRows("health_daily_rollup", USER_A)).isZero();
    assertThat(countUserRows("hc_device_daily_total", USER_A)).isZero();
    assertThat(countUserRows("hc_sync_state", USER_A)).isZero();

    // User B untouched in every single table
    assertThat(countUserRows("hc_record", USER_B)).isEqualTo(bRecordsBefore);
    assertThat(countUserRows("hc_heart_rate_sample", USER_B)).isEqualTo(bSamplesBefore);
    assertThat(countUserSleepStages(USER_B)).isEqualTo(bStagesBefore);
    assertThat(countUserRows("health_daily_rollup", USER_B)).isEqualTo(bRollupsBefore);
    assertThat(countUserRows("hc_device_daily_total", USER_B)).isEqualTo(bDailyTotalsBefore);
    assertThat(countUserRows("hc_sync_state", USER_B)).isEqualTo(bSyncStateBefore);

    // Second DELETE -> 204 idempotent, User B still untouched
    mockMvc
        .perform(delete("/api/health/data").header("Authorization", "Bearer m3-token-a"))
        .andExpect(status().isNoContent());

    assertThat(countUserRows("hc_record", USER_B)).isEqualTo(bRecordsBefore);
    assertThat(countUserRows("hc_heart_rate_sample", USER_B)).isEqualTo(bSamplesBefore);
    assertThat(countUserSleepStages(USER_B)).isEqualTo(bStagesBefore);

    // Global orphan check across sample and stage tables
    Integer orphanSamples =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM hc_heart_rate_sample s LEFT JOIN hc_record r ON r.id = s.record_pk WHERE r.id IS NULL")
            .query(Integer.class)
            .single();
    Integer orphanStages =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM hc_sleep_stage st LEFT JOIN hc_record r ON r.id = st.record_pk WHERE r.id IS NULL")
            .query(Integer.class)
            .single();
    assertThat(orphanSamples).isZero();
    assertThat(orphanStages).isZero();
  }

  // --- 4. API surface: auth 401, range boundaries, vitals/intraday, sleep stages 404, query-param coercion ---

  @Test
  void unauthenticatedReadsAndDeleteReturn401() throws Exception {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    mockMvc
        .perform(get("/api/health/daily").param("from", today.toString()).param("to", today.toString()))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(get("/api/health/sleep").param("from", today.toString()).param("to", today.toString()))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/health/sleep/1/stages")).andExpect(status().isUnauthorized());
    mockMvc
        .perform(
            get("/api/health/heart-rate/intraday")
                .param("date", today.toString())
                .param("zone", "UTC"))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(
            get("/api/health/vitals")
                .param("type", "BLOOD_PRESSURE")
                .param("from", today.toString())
                .param("to", today.toString()))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/health/vitals/latest")).andExpect(status().isUnauthorized());
    mockMvc
        .perform(
            get("/api/health/exercise").param("from", today.toString()).param("to", today.toString()))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(delete("/api/health/data")).andExpect(status().isUnauthorized());
  }

  @Test
  void vitalsAndExerciseBoundariesAndSleepStages404Checks() throws Exception {
    LocalDate today = LocalDate.now(ZoneOffset.UTC);

    // Vitals 92 days -> 200; 93 days -> 400
    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer m3-token-a")
                .param("type", "BLOOD_PRESSURE")
                .param("from", today.minusDays(91).toString())
                .param("to", today.toString()))
        .andExpect(status().isOk());
    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer m3-token-a")
                .param("type", "BLOOD_PRESSURE")
                .param("from", today.minusDays(92).toString())
                .param("to", today.toString()))
        .andExpect(status().isBadRequest());

    // Exercise 92 days -> 200; 93 days -> 400
    mockMvc
        .perform(
            get("/api/health/exercise")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", today.minusDays(91).toString())
                .param("to", today.toString()))
        .andExpect(status().isOk());
    mockMvc
        .perform(
            get("/api/health/exercise")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", today.minusDays(92).toString())
                .param("to", today.toString()))
        .andExpect(status().isBadRequest());

    // Non-vital type on /vitals -> 400
    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer m3-token-a")
                .param("type", "STEPS")
                .param("from", today.toString())
                .param("to", today.toString()))
        .andExpect(status().isBadRequest());

    // Intraday HEART_RATE works with PT1M, PT5M, PT15M; invalid bucket PT30M -> 400
    mockMvc
        .perform(
            get("/api/health/heart-rate/intraday")
                .header("Authorization", "Bearer m3-token-a")
                .param("date", today.toString())
                .param("zone", "UTC")
                .param("bucket", "PT15M"))
        .andExpect(status().isOk());
    mockMvc
        .perform(
            get("/api/health/heart-rate/intraday")
                .header("Authorization", "Bearer m3-token-a")
                .param("date", today.toString())
                .param("zone", "UTC")
                .param("bucket", "PT30M"))
        .andExpect(status().isBadRequest());

    // Non-sleep record ID on /sleep/{id}/stages -> 404 (even if owned by caller)
    Instant t = today.minusDays(1).atTime(10, 0).toInstant(ZoneOffset.UTC);
    mockMvc
        .perform(
            post("/api/health/sync/EXERCISE_SESSION")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "ex-not-sleep",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "subtype": 56,
                        "title": "Run"
                      }]
                    }
                    """
                        .formatted(t, t, t.plus(30, ChronoUnit.MINUTES))))
        .andExpect(status().isOk());
    Long exId =
        jdbcClient
            .sql("SELECT id FROM hc_record WHERE user_id = :u AND hc_record_id = 'ex-not-sleep'")
            .param("u", USER_A)
            .query(Long.class)
            .single();

    mockMvc
        .perform(
            get("/api/health/sleep/" + exId + "/stages")
                .header("Authorization", "Bearer m3-token-a"))
        .andExpect(status().isNotFound());
  }

  @Test
  void readEndpointsCannotBeCoercedIntoReturningAnotherUsersDataViaQueryParams() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    seedFullDataSetForUser("m3-token-b", day, "b");

    // User A passes ?userId=USER_B and ?user_id=USER_B on every read endpoint -> must get empty/null
    String dailyJson =
        mockMvc
            .perform(
                get("/api/health/daily")
                    .header("Authorization", "Bearer m3-token-a")
                    .param("from", day.toString())
                    .param("to", day.toString())
                    .param("metrics", "STEPS,HR,SLEEP_MIN")
                    .param("userId", USER_B.toString())
                    .param("user_id", USER_B.toString()))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    JsonNode metrics = objectMapper.readTree(dailyJson).get("days").get(0).get("metrics");
    assertThat(metrics.get("STEPS").isNull()).isTrue();
    assertThat(metrics.get("HR").isNull()).isTrue();
    assertThat(metrics.get("SLEEP_MIN").isNull()).isTrue();

    mockMvc
        .perform(
            get("/api/health/sleep")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());

    mockMvc
        .perform(
            get("/api/health/heart-rate/intraday")
                .header("Authorization", "Bearer m3-token-a")
                .param("date", day.toString())
                .param("zone", "UTC")
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());

    mockMvc
        .perform(
            get("/api/health/vitals")
                .header("Authorization", "Bearer m3-token-a")
                .param("type", "BLOOD_PRESSURE")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());

    mockMvc
        .perform(
            get("/api/health/vitals/latest")
                .header("Authorization", "Bearer m3-token-a")
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());

    mockMvc
        .perform(
            get("/api/health/exercise")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());

    mockMvc
        .perform(
            get("/api/health/sync/status")
                .header("Authorization", "Bearer m3-token-a")
                .param("userId", USER_B.toString()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$").isEmpty());
  }

  // --- 5. EXPLAIN tests bind production SQL and are shown to fail when the index/window goes away ---

  @Test
  void intradayPlanUsesPkIndexAndFallsBackToSeqScanWhenPkIsDropped() {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    Instant start = day.atStartOfDay(ZoneOffset.UTC).toInstant();

    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT :userA, CAST(:dayStart AS timestamptz) + (g * interval '1 minute'), 1, 70
            FROM generate_series(1, 100) AS g
            """)
        .param("userA", USER_A)
        .param("dayStart", Timestamp.from(start))
        .update();

    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT :userB, CAST(:baseTime AS timestamptz) + (g * interval '1 minute'), 2, 72
            FROM generate_series(1, 5000) AS g
            """)
        .param("userB", USER_B)
        .param("baseTime", Timestamp.from(start.minus(30, ChronoUnit.DAYS)))
        .update();

    jdbcClient.sql("ANALYZE hc_heart_rate_sample").update();

    // The production statement, with its :bucket parameter bound, not a copy of it.
    String planWithIndex = intradayPlan(start);
    assertThat(planWithIndex).contains("hc_heart_rate_sample_pkey");
    assertThat(planWithIndex).doesNotContain("Seq Scan on hc_heart_rate_sample");

    // Drop the PK inside a rolled-back transaction: the same production SQL must go red.
    String planWithoutIndex =
        transactionTemplate.execute(
            status -> {
              status.setRollbackOnly();
              jdbcClient
                  .sql("ALTER TABLE hc_heart_rate_sample DROP CONSTRAINT hc_heart_rate_sample_pkey")
                  .update();
              jdbcClient.sql("ANALYZE hc_heart_rate_sample").update();
              return intradayPlan(start);
            });

    assertThat(planWithoutIndex).contains("Seq Scan on hc_heart_rate_sample");
    assertThat(planWithoutIndex).doesNotContain("hc_heart_rate_sample_pkey");
  }

  private String intradayPlan(Instant start) {
    return String.join(
        "\n",
        jdbcClient
            .sql("EXPLAIN (FORMAT TEXT) " + HealthReadRepository.HEART_RATE_INTRADAY_SQL)
            .param("bucket", "PT5M")
            .param("startOfDay", Timestamp.from(start))
            .param("startOfNextDay", Timestamp.from(start.plus(1, ChronoUnit.DAYS)))
            .param("userId", USER_A)
            .query((rs, rowNum) -> rs.getString(1))
            .list());
  }

  @Test
  void retentionEnvelopeScanUsesPartialHrEndTimeIndexAndFallsBackWithoutIt() {
    // 40,000 HEART_RATE rows spread over 400 days plus 40,000 non-HR rows, so the partial index on
    // hc_record(end_time) WHERE record_type = 'HEART_RATE' is the cheaper path for a narrow cutoff.
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time,
                                   start_offset_sec, end_offset_sec, local_date, data_origin,
                                   last_modified, received_at)
            SELECT :u, 'idx-hr-' || g, 'HEART_RATE',
                   now() - ((g % 400) * interval '1 day') - interval '1 hour',
                   now() - ((g % 400) * interval '1 day'),
                   0, 0, (now() - ((g % 400) * interval '1 day'))::date, 'test', now(), now()
            FROM generate_series(1, 40000) AS g
            """)
        .param("u", USER_A)
        .update();
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time,
                                   start_offset_sec, end_offset_sec, local_date, data_origin,
                                   last_modified, received_at)
            SELECT :u, 'idx-st-' || g, 'STEPS',
                   now() - ((g % 400) * interval '1 day') - interval '1 hour',
                   now() - ((g % 400) * interval '1 day'),
                   0, 0, (now() - ((g % 400) * interval '1 day'))::date, 'test', now(), now()
            FROM generate_series(1, 40000) AS g
            """)
        .param("u", USER_B)
        .update();
    jdbcClient.sql("ANALYZE hc_record").update();

    Timestamp cutoff = Timestamp.from(Instant.now().minus(380, ChronoUnit.DAYS));
    String scanSql =
        "SELECT id FROM hc_record WHERE record_type = 'HEART_RATE' AND end_time < ? LIMIT ?";

    String planWithIndex =
        String.join("\n", jdbcTemplate.queryForList("EXPLAIN (FORMAT TEXT) " + scanSql, String.class, cutoff, 10000));
    assertThat(planWithIndex).contains("idx_hc_record_hr_end_time");

    String planWithoutIndex =
        transactionTemplate.execute(
            status -> {
              status.setRollbackOnly();
              jdbcClient.sql("DROP INDEX idx_hc_record_hr_end_time").update();
              jdbcClient.sql("ANALYZE hc_record").update();
              return String.join(
                  "\n",
                  jdbcTemplate.queryForList(
                      "EXPLAIN (FORMAT TEXT) " + scanSql, String.class, cutoff, 10000));
            });

    assertThat(planWithoutIndex).contains("Seq Scan on hc_record");
    assertThat(planWithoutIndex).doesNotContain("idx_hc_record_hr_end_time");
  }

  @Test
  void retentionUnlockFailureAbortsTheConnectionAndStillReturnsAResult() {
    // The advisory unlock is simulated to fail after the real unlock has run (so no lock leaks);
    // the connection abort is intercepted instead of closing a pooled connection for real.
    AtomicBoolean aborted = new AtomicBoolean(false);
    JdbcTemplate proxyTemplate = new JdbcTemplate(unlockFailingDataSource(aborted));
    RetentionJob job =
        new RetentionJob(proxyTemplate, transactionTemplate, healthProperties, Clock.fixed(Instant.now(), ZoneOffset.UTC));

    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            VALUES (:u, now() - interval '200 days', 1, 70),
                   (:u, now() - interval '1 day', 1, 72)
            """)
        .param("u", USER_A)
        .update();

    RetentionJob.PurgeResult result = job.purgeExpiredHeartRateData();

    assertThat(result.lockAcquired()).isTrue();
    assertThat(result.samplesDeleted()).isEqualTo(1);
    assertThat(aborted)
        .as("unlock failure must abort the connection so the session-level lock cannot leak")
        .isTrue();

    // The lock must be free again for the next purge.
    RetentionJob nextJob =
        new RetentionJob(jdbcTemplate, transactionTemplate, healthProperties, Clock.fixed(Instant.now(), ZoneOffset.UTC));
    assertThat(nextJob.purgeExpiredHeartRateData().lockAcquired()).isTrue();
  }

  @Test
  void abortedPooledConnectionIsDroppedAndStillLeavesThePoolServing() throws Exception {
    HikariDataSource hikari = (HikariDataSource) dataSource;
    int totalBefore = hikari.getHikariPoolMXBean().getTotalConnections();

    // Same call the failed-unlock path makes on the Hikari proxy connection.
    Connection con = dataSource.getConnection();
    con.abort(Runnable::run);
    // Whether close() on an aborted proxy throws (this Hikari does) or returns quietly is a pool
    // implementation detail, so it is not asserted. The contract is that the dead connection does
    // not wedge the pool: the retention lock-release path aborts a connection and must keep
    // serving afterwards.
    try {
      con.close();
    } catch (Exception poolReportedAbort) {
      // ignored: only the pool's recovery is contract
    }

    Integer one = jdbcClient.sql("SELECT 1").query(Integer.class).single();
    assertThat(one).isEqualTo(1);
    assertThat(hikari.getHikariPoolMXBean().getActiveConnections()).isZero();
    assertThat(hikari.getHikariPoolMXBean().getTotalConnections()).isLessThanOrEqualTo(totalBefore);
  }

  /** Delegates to the real pool, but makes {@code pg_advisory_unlock} fail on the proxied session. */
  private DataSource unlockFailingDataSource(AtomicBoolean aborted) {
    return (DataSource)
        Proxy.newProxyInstance(
            getClass().getClassLoader(),
            new Class<?>[] {DataSource.class},
            (proxy, method, args) -> {
              if (!method.getName().startsWith("getConnection")) {
                return method.invoke(dataSource, args);
              }
              Connection real = (Connection) method.invoke(dataSource, args);
              return Proxy.newProxyInstance(
                  getClass().getClassLoader(),
                  new Class<?>[] {Connection.class},
                  (p, m, a) -> {
                    if (m.getName().equals("abort")) {
                      aborted.set(true);
                      return null;
                    }
                    Object value = m.invoke(real, a);
                    if (m.getName().equals("prepareStatement")
                        && ((String) a[0]).contains("pg_advisory_unlock")) {
                      PreparedStatement realPs = (PreparedStatement) value;
                      try (ResultSet rs = realPs.executeQuery()) {
                        // Real unlock released, so the pooled session does not leak the lock.
                        assertThat(rs.next() && rs.getBoolean(1)).isTrue();
                      }
                      realPs.close();
                      return Proxy.newProxyInstance(
                          getClass().getClassLoader(),
                          new Class<?>[] {PreparedStatement.class},
                          (p2, m2, a2) -> {
                            if (m2.getName().equals("executeQuery")) {
                              throw new SQLException("simulated advisory unlock failure");
                            }
                            return null;
                          });
                    }
                    return value;
                  });
            });
  }

  // --- 7. M4/M5 dailyTotals contract tests ---

  @ParameterizedTest
  @EnumSource(
      value = HealthRecordType.class,
      names = {"STEPS", "DISTANCE", "ACTIVE_CALORIES", "SLEEP_SESSION"})
  void dailyTotalsAcceptedForActivityAndSleepTypesAndOverwritePriorTotals(HealthRecordType type)
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant firstRead = Instant.now().minus(2, ChronoUnit.HOURS);
    Instant secondRead = firstRead.plus(1, ChronoUnit.MINUTES);

    mockMvc
        .perform(
            post("/api/health/sync/" + type.name())
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": 1234.5 }]
                    }
                    """
                        .formatted(firstRead, day)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.affectedDates[0]").value(day.toString()));

    // Overwrite on same date with zero (0 is valid and must replace 1234.5) by a later read
    mockMvc
        .perform(
            post("/api/health/sync/" + type.name())
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": 0 }]
                    }
                    """
                        .formatted(secondRead, day)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));

    String metricName =
        switch (type) {
          case STEPS -> "STEPS";
          case DISTANCE -> "DISTANCE_M";
          case ACTIVE_CALORIES -> "ACTIVE_KCAL";
          case SLEEP_SESSION -> "SLEEP_MIN";
          default -> throw new IllegalStateException();
        };

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", metricName))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics." + metricName + ".sum").value(0));

    // Sync state recorded even for dailyTotals-only batch
    Integer syncRows =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM hc_sync_state WHERE user_id = :u AND record_type = :t")
            .param("u", USER_A)
            .param("t", type.name())
            .query(Integer.class)
            .single();
    assertThat(syncRows).isEqualTo(1);
  }

  @ParameterizedTest
  @EnumSource(
      value = HealthRecordType.class,
      names = {
        "EXERCISE_SESSION",
        "HEART_RATE",
        "RESTING_HEART_RATE",
        "HRV_RMSSD",
        "OXYGEN_SATURATION",
        "RESPIRATORY_RATE",
        "BLOOD_PRESSURE",
        "BODY_TEMPERATURE"
      })
  void dailyTotalsRejectedWith400ForUnsupportedRecordTypes(HealthRecordType type) throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    mockMvc
        .perform(
            post("/api/health/sync/" + type.name())
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": 100 }]
                    }
                    """
                        .formatted(Instant.now().minus(1, ChronoUnit.HOURS), day)))
        .andExpect(status().isBadRequest());
  }

  @Test
  void dailyTotalsCountToward1000ItemCapAndValidateFields() throws Exception {
    LocalDate base = LocalDate.now(ZoneOffset.UTC).minusDays(10);
    Instant readAt = Instant.now().minus(1, ChronoUnit.HOURS);

    // 500 upserts + 300 deletions + 200 dailyTotals = 1000 -> 200
    String okBatch = buildMixedCapBatch(base, 500, 300, 200);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(okBatch))
        .andExpect(status().isOk());

    // 500 upserts + 300 deletions + 201 dailyTotals = 1001 -> 413
    String overCapBatch = buildMixedCapBatch(base, 500, 300, 201);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(overCapBatch))
        .andExpect(status().is(413));

    // A null value is "no data" (valid since V5), so it must count toward the cap like any other
    // entry: 700 deletions + 300 null totals = 1000 -> 200, 1001 -> 413.
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(buildNullTotalsCapBatch(base, 700, 300)))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(buildNullTotalsCapBatch(base, 701, 300)))
        .andExpect(status().is(413));

    // Negative value, null date, null element -> 400
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": -1 }]
                    }
                    """
                        .formatted(readAt, base)))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": null, "value": 100 }]
                    }
                    """
                        .formatted(readAt)))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [null]
                    }
                    """
                        .formatted(readAt)))
        .andExpect(status().isBadRequest());
  }

  @Test
  void sleepSessionDailyTotalOverridesSleepMinWhilePreservingStageRollupsFromWinningOrigin()
      throws Exception {
    LocalDate wakeDay = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant s1 = wakeDay.minusDays(1).atTime(23, 0).toInstant(ZoneOffset.UTC);
    Instant e1 = wakeDay.atTime(7, 0).toInstant(ZoneOffset.UTC); // 480 min

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer m3-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "sleep-with-dt",
                        "lastModified": "%s",
                        "dataOrigin": "com.wear",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "stages": [
                          { "start": "%s", "end": "%s", "stage": 5 },
                          { "start": "%s", "end": "%s", "stage": 6 }
                        ]
                      }],
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": 455 }]
                    }
                    """
                        .formatted(
                            e1,
                            s1,
                            e1,
                            s1,
                            s1.plus(90, ChronoUnit.MINUTES),
                            s1.plus(90, ChronoUnit.MINUTES),
                            s1.plus(150, ChronoUnit.MINUTES),
                            Instant.now().minus(1, ChronoUnit.HOURS),
                            wakeDay)))
        .andExpect(status().isOk());

    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer m3-token-a")
                .param("from", wakeDay.toString())
                .param("to", wakeDay.toString())
                .param("metrics", "SLEEP_MIN,SLEEP_DEEP_MIN,SLEEP_REM_MIN"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.SLEEP_MIN.sum").value(455))
        .andExpect(jsonPath("$.days[0].metrics.SLEEP_DEEP_MIN.sum").value(90.0))
        .andExpect(jsonPath("$.days[0].metrics.SLEEP_REM_MIN.sum").value(60.0));
  }

  // --- Helpers ---

  private void seedFullDataSetForUser(String token, LocalDate day, String prefix) throws Exception {
    Instant t1 = day.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(9, 30).toInstant(ZoneOffset.UTC);
    Instant sleepStart = day.minusDays(1).atTime(23, 0).toInstant(ZoneOffset.UTC);
    Instant sleepEnd = day.atTime(7, 0).toInstant(ZoneOffset.UTC);

    // 1. STEPS + device daily total
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "%s-step",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "value": 5000
                      }],
                      "totalsReadAt": "%s",
                      "dailyTotals": [{ "date": "%s", "value": 5200 }]
                    }
                    """
                        .formatted(
                            prefix,
                            t2,
                            t1,
                            t2,
                            Instant.now().minus(1, ChronoUnit.HOURS),
                            day)))
        .andExpect(status().isOk());

    // 2. HEART_RATE + 2 samples
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "%s-hr",
                        "lastModified": "%s",
                        "dataOrigin": "com.wear",
                        "start": "%s",
                        "end": "%s",
                        "samples": [
                          { "t": "%s", "bpm": 68 },
                          { "t": "%s", "bpm": 74 }
                        ]
                      }]
                    }
                    """
                        .formatted(prefix, t2, t1, t2, t1, t1.plus(1, ChronoUnit.MINUTES))))
        .andExpect(status().isOk());

    // 3. SLEEP_SESSION + 2 stages
    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "%s-sleep",
                        "lastModified": "%s",
                        "dataOrigin": "com.wear",
                        "start": "%s",
                        "end": "%s",
                        "stages": [
                          { "start": "%s", "end": "%s", "stage": 5 },
                          { "start": "%s", "end": "%s", "stage": 4 }
                        ]
                      }]
                    }
                    """
                        .formatted(
                            prefix,
                            sleepEnd,
                            sleepStart,
                            sleepEnd,
                            sleepStart,
                            sleepStart.plus(1, ChronoUnit.HOURS),
                            sleepStart.plus(1, ChronoUnit.HOURS),
                            sleepStart.plus(3, ChronoUnit.HOURS))))
        .andExpect(status().isOk());

    // 4. BLOOD_PRESSURE
    mockMvc
        .perform(
            post("/api/health/sync/BLOOD_PRESSURE")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "%s-bp",
                        "lastModified": "%s",
                        "dataOrigin": "com.omron",
                        "start": "%s",
                        "end": "%s",
                        "value": 118,
                        "value2": 78
                      }]
                    }
                    """
                        .formatted(prefix, t1, t1, t1)))
        .andExpect(status().isOk());

    // 5. EXERCISE_SESSION
    mockMvc
        .perform(
            post("/api/health/sync/EXERCISE_SESSION")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "%s-ex",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "subtype": 56,
                        "title": "Run"
                      }]
                    }
                    """
                        .formatted(prefix, t2, t1, t2)))
        .andExpect(status().isOk());
  }

  /** Counts the connections JdbcTemplate opens, so chunking on one connection is provable. */
  private static final class CountingDataSource extends DelegatingDataSource {

    private final AtomicInteger connections = new AtomicInteger();

    private CountingDataSource(DataSource target) {
      super(target);
    }

    @Override
    public Connection getConnection() throws SQLException {
      connections.incrementAndGet();
      return super.getConnection();
    }

    @Override
    public Connection getConnection(String username, String password) throws SQLException {
      connections.incrementAndGet();
      return super.getConnection(username, password);
    }
  }

  private int countUserRows(String table, UUID userId) {
    Integer count =
        jdbcClient
            .sql("SELECT COUNT(*) FROM " + table + " WHERE user_id = :u")
            .param("u", userId)
            .query(Integer.class)
            .single();
    return count == null ? 0 : count;
  }

  private int countUserSleepStages(UUID userId) {
    Integer count =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM hc_sleep_stage st JOIN hc_record r ON r.id = st.record_pk WHERE r.user_id = :u")
            .param("u", userId)
            .query(Integer.class)
            .single();
    return count == null ? 0 : count;
  }

  private String buildNullTotalsCapBatch(
      LocalDate baseDate, int deletionCount, int nullTotalCount) {
    Instant readAt = Instant.now().minus(1, ChronoUnit.HOURS);
    StringBuilder sb = new StringBuilder("{\"zone\":\"UTC\",\"totalsReadAt\":\"");
    sb.append(readAt).append("\",\"deletions\":[");
    for (int i = 0; i < deletionCount; i++) {
      if (i > 0) sb.append(',');
      sb.append("\"nullcap-d-").append(i).append("\"");
    }
    sb.append("],\"dailyTotals\":[");
    for (int i = 0; i < nullTotalCount; i++) {
      if (i > 0) sb.append(',');
      sb.append("{\"date\":\"").append(baseDate.minusDays(i)).append("\",\"value\":null}");
    }
    sb.append("]}");
    return sb.toString();
  }

  private String buildMixedCapBatch(
      LocalDate baseDate, int upsertCount, int deletionCount, int dailyTotalCount) {
    Instant t1 = baseDate.atTime(10, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = baseDate.atTime(10, 5).toInstant(ZoneOffset.UTC);
    StringBuilder sb = new StringBuilder("{\"zone\":\"UTC\",\"upserts\":[");
    for (int i = 0; i < upsertCount; i++) {
      if (i > 0) sb.append(',');
      sb.append("{\"id\":\"cap-u-")
          .append(i)
          .append("\",\"lastModified\":\"")
          .append(t2)
          .append("\",\"dataOrigin\":\"com.fit\",\"start\":\"")
          .append(t1)
          .append("\",\"end\":\"")
          .append(t2)
          .append("\",\"value\":10}");
    }
    sb.append("],\"deletions\":[");
    for (int i = 0; i < deletionCount; i++) {
      if (i > 0) sb.append(',');
      sb.append("\"cap-d-").append(i).append("\"");
    }
    sb.append("],\"totalsReadAt\":\"")
        .append(Instant.now().minus(1, ChronoUnit.HOURS))
        .append("\",\"dailyTotals\":[");
    for (int i = 0; i < dailyTotalCount; i++) {
      if (i > 0) sb.append(',');
      sb.append("{\"date\":\"").append(baseDate.minusDays(i)).append("\",\"value\":100}");
    }
    sb.append("]}");
    return sb.toString();
  }
}
