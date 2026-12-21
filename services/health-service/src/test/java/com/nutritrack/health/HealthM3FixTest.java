package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.persistence.RollupRepository;
import com.nutritrack.health.service.RetentionJob;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;

import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.support.TransactionTemplate;

/** M3 review-fix coverage: HR rollup scan bounds, offset-aware affected dates, DB and API guards. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3FixTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000701");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000702");
  private static final Pattern PLAN_ACTUAL_ROWS =
      Pattern.compile("hc_heart_rate_sample.*\\(actual[^)]*rows=([0-9.]+) loops=(\\d+)\\)");

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private TransactionTemplate transactionTemplate;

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
  void recomputeHeartRateScanIsBoundedToTheDateWindow() {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    seedNinetyDaysOfHeartRate(USER_A);

    String plan =
        String.join(
            "\n",
            jdbcTemplate.queryForList(
                "EXPLAIN (ANALYZE, FORMAT TEXT) "
                    + withLiterals(
                        "WITH " + RollupRepository.HR_SAMPLE_DAYS_CTE
                            + " SELECT COUNT(*) FROM sample_days WHERE sample_date = ANY(?)",
                        List.of(
                            "'" + USER_A + "'::uuid",
                            "'" + day.minusDays(1).atTime(6, 0).toInstant(ZoneOffset.UTC) + "'::timestamptz",
                            "'" + day.plusDays(1).atTime(18, 0).toInstant(ZoneOffset.UTC) + "'::timestamptz",
                            "'" + USER_A + "'::uuid",
                            "ARRAY['" + day + "']::date[]",
                            "ARRAY['" + day + "']::date[]")),
                String.class));

    assertThat(plan).contains("hc_heart_rate_sample_pkey");
    assertThat(plan).doesNotContain("Seq Scan on hc_heart_rate_sample");
    long touched = samplesTouched(plan);
    // The window holds two 200-sample envelopes (the day and the one before it); the unbounded
    // query read all 18000 samples.
    assertThat(touched).as("heap rows read from hc_heart_rate_sample\n" + plan).isPositive().isLessThanOrEqualTo(400);
  }

  @Test
  void heartRateUpdateAcrossOffsetClearsRollupOnPreviousEndDate() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    // 14:55Z..15:05Z at +09:00: samples after 15:00Z fall on d+1 locally.
    postHeartRate(
        """
        {"zone":"UTC","upserts":[{"id":"hr-off","lastModified":"%s","dataOrigin":"com.samsung.android.wear",
          "start":"%s","end":"%s","startOffsetSec":32400,"endOffsetSec":32400,
          "samples":[{"t":"%s","bpm":70},{"t":"%s","bpm":72}]}]}
        """
            .formatted(
                at(d, 15, 6),
                at(d, 14, 55),
                at(d, 15, 5),
                at(d, 14, 55),
                at(d, 15, 5)));
    assertThat(hrRollupCount(USER_A, d.plusDays(1))).isEqualTo(1);

    // Update in UTC: only the record's own offset can locate its old end on d+1.
    postHeartRate(
        """
        {"zone":"UTC","upserts":[{"id":"hr-off","lastModified":"%s","dataOrigin":"com.samsung.android.wear",
          "start":"%s","end":"%s","startOffsetSec":0,"endOffsetSec":0,
          "samples":[{"t":"%s","bpm":80}]}]}
        """
            .formatted(at(d, 16, 0), at(d, 14, 55), at(d, 14, 56), at(d, 14, 55)));

    assertThat(hrRollupCount(USER_A, d.plusDays(1))).as("stale d+1 rollup").isZero();
    assertThat(hrRollupCount(USER_A, d)).isEqualTo(1);
  }

  @Test
  void multiDayHeartRateEnvelopeRecomputesEveryInterveningDate() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    postHeartRate(
        """
        {"zone":"UTC","upserts":[{"id":"hr-multi","lastModified":"%s","dataOrigin":"com.samsung.android.wear",
          "start":"%s","end":"%s","startOffsetSec":0,"endOffsetSec":0,
          "samples":[{"t":"%s","bpm":60},{"t":"%s","bpm":70},{"t":"%s","bpm":80}]}]}
        """
            .formatted(
                at(d.plusDays(2), 12, 1),
                at(d, 12, 0),
                at(d.plusDays(2), 12, 0),
                at(d, 12, 0),
                at(d.plusDays(1), 12, 0),
                at(d.plusDays(2), 12, 0)));

    assertThat(hrRollupCount(USER_A, d)).isEqualTo(1);
    assertThat(hrRollupCount(USER_A, d.plusDays(1))).as("middle day").isEqualTo(1);
    assertThat(hrRollupCount(USER_A, d.plusDays(2))).isEqualTo(1);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"deletions":["hr-multi"]}
                    """))
        .andExpect(status().isOk());

    assertThat(hrRollupCount(USER_A, d)).isZero();
    assertThat(hrRollupCount(USER_A, d.plusDays(1))).as("middle day after delete").isZero();
    assertThat(hrRollupCount(USER_A, d.plusDays(2))).isZero();
  }

  @Test
  void heartRateWithoutOffsetsIsAttributedByLocalDate() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(5);
    postHeartRate(
        """
        {"zone":"UTC","upserts":[{"id":"hr-nooff","lastModified":"%s","dataOrigin":"com.samsung.android.wear",
          "start":"%s","end":"%s",
          "samples":[{"t":"%s","bpm":90},{"t":"%s","bpm":95}]}]}
        """
            .formatted(
                at(d.plusDays(1), 0, 10),
                at(d, 23, 50),
                at(d.plusDays(1), 0, 10),
                at(d, 23, 55),
                at(d.plusDays(1), 0, 5)));

    // Without an offset, every sample belongs to the record's local date, even after midnight.
    assertThat(hrRollupCount(USER_A, d)).isEqualTo(1);
    assertThat(hrRollupSampleCount(USER_A, d)).as("samples attributed to d").isEqualTo(2);
    assertThat(hrRollupCount(USER_A, d.plusDays(1))).isZero();
  }

  @Test
  void dailyTotalOutsidePostgresOrSkewRangeIsRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"2099-01-01","value":1}],
                     "totalsReadAt":"%s"}
                    """
                        .formatted(Instant.now())))
        .andExpect(status().isBadRequest());
  }

  @Test
  void olderCaptureCannotOverwriteNewerTotal() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    postTotals(d, "9000", Instant.now().minus(10, ChronoUnit.MINUTES));

    MvcResult late = postTotals(d, "4000", Instant.now().minus(60, ChronoUnit.MINUTES));

    assertThat(storedTotal(d)).isEqualByComparingTo("9000");
    assertThat(late.getResponse().getContentAsString()).contains("\"supersededDailyTotals\":[\"" + d + "\"]");
  }

  @Test
  void newerCaptureWithLowerTotalLowersStoredValue() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    postTotals(d, "9000", Instant.now().minus(60, ChronoUnit.MINUTES));

    MvcResult corrected = postTotals(d, "6000", Instant.now().minus(10, ChronoUnit.MINUTES));

    assertThat(storedTotal(d)).isEqualByComparingTo("6000");
    assertThat(corrected.getResponse().getContentAsString()).contains("\"supersededDailyTotals\":[]");
  }

  @Test
  void sameReadTimeWithDifferentValueStoresIncomingAndReportsItWritten() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant readAt = Instant.now().minus(30, ChronoUnit.MINUTES);
    postTotals(d, "9000", readAt);

    // A tie is not a supersession: the incoming value wins and is reported as written.
    MvcResult tie = postTotals(d, "4000", readAt);

    assertThat(storedTotal(d)).isEqualByComparingTo("4000");
    assertThat(tie.getResponse().getContentAsString()).contains("\"supersededDailyTotals\":[]");
  }

  @Test
  void identicalReplayLeavesStoredValueUnchanged() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant readAt = Instant.now().minus(30, ChronoUnit.MINUTES);
    postTotals(d, "9000", readAt);
    Timestamp capturedBefore = storedCapturedAt(d);

    MvcResult replay = postTotals(d, "9000", readAt);

    // Value-level idempotency: the value and captured_at are unchanged. updated_at may move.
    assertThat(storedTotal(d)).isEqualByComparingTo("9000");
    assertThat(storedCapturedAt(d)).isEqualTo(capturedBefore);
    assertThat(replay.getResponse().getContentAsString()).contains("\"supersededDailyTotals\":[]");
  }

  private Timestamp storedCapturedAt(LocalDate d) {
    return jdbcClient
        .sql(
            "SELECT captured_at FROM hc_device_daily_total"
                + " WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d")
        .param("u", USER_A)
        .param("d", d)
        .query(Timestamp.class)
        .single();
  }

  @Test
  void dailyTotalsWithoutTotalsReadAtAreRejected() throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"2026-01-02","value":1}]}
                    """))
        .andExpect(status().isBadRequest());
  }

  @Test
  void totalsReadAtInTheFutureWithinSkewIsClampedToReceiptTime() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant future = Instant.now().plus(1, ChronoUnit.HOURS);

    postTotals(d, "5000", future);

    Instant captured =
        jdbcClient
            .sql(
                "SELECT captured_at FROM hc_device_daily_total"
                    + " WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d")
            .param("u", USER_A)
            .param("d", d)
            .query(Timestamp.class)
            .single()
            .toInstant();
    assertThat(captured).isBefore(future);
  }

  @Test
  void totalsReadAtBeyondMaxFutureSkewIsRejected() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"%s","value":5000}],
                     "totalsReadAt":"%s"}
                    """
                        .formatted(d, Instant.now().plus(25, ChronoUnit.HOURS))))
        .andExpect(status().isBadRequest());
  }

  private MvcResult postTotals(LocalDate d, String value, Instant readAt) throws Exception {
    return mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"%s","value":%s}],
                     "totalsReadAt":"%s"}
                    """
                        .formatted(d, value, readAt)))
        .andExpect(status().isOk())
        .andReturn();
  }

  private BigDecimal storedTotal(LocalDate d) {
    return jdbcClient
        .sql(
            "SELECT value_sum FROM hc_device_daily_total"
                + " WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d")
        .param("u", USER_A)
        .param("d", d)
        .query(BigDecimal.class)
        .single();
  }

  @Test
  void missingQueryParameterReturnsJsonErrorBody() throws Exception {
    mockMvc
        .perform(get("/api/health/daily").header("Authorization", "Bearer token-a").param("to", "2026-01-02"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").value("Missing required parameter: from"));
  }

  @Test
  void malformedQueryParameterReturnsJsonErrorBody() throws Exception {
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer token-a")
                .param("from", "not-a-date")
                .param("to", "2026-01-02"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").value("Invalid parameter: from"));
  }

  @Test
  void retentionPartialIndexIsPresent() {
    Integer count =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM pg_indexes WHERE tablename = 'hc_record'"
                    + " AND indexname = 'idx_hc_record_hr_end_time'")
            .query(Integer.class)
            .single();
    assertThat(count).isEqualTo(1);
  }

  @Test
  void retentionEnvelopeDeleteUsesHeartRateEndTimeIndex() {
    // Many non-HR rows so the planner has a reason to avoid a sequential scan.
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time,
                                   local_date, data_origin, last_modified, received_at)
            SELECT :u, 'steps-' || g, 'STEPS', now() - interval '2 years' + g * interval '1 minute',
                   now() - interval '2 years' + g * interval '1 minute', CURRENT_DATE,
                   'test', now(), now()
            FROM generate_series(1, 5000) AS g
            """)
        .param("u", USER_A)
        .update();
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time,
                                   local_date, data_origin, last_modified, received_at)
            SELECT :u, 'hr-old-' || g, 'HEART_RATE', now() - interval '2 years' + g * interval '1 minute',
                   now() - interval '2 years' + g * interval '1 minute', CURRENT_DATE,
                   'test', now(), now()
            FROM generate_series(1, 50) AS g
            """)
        .param("u", USER_A)
        .update();
    jdbcClient.sql("ANALYZE hc_record").update();

    String cutoff = "'" + Instant.now().minus(90, ChronoUnit.DAYS) + "'::timestamptz";
    String sql = withLiterals(RetentionJob.DELETE_ENVELOPES_CHUNK, List.of(cutoff, "10000"));

    // enable_seqscan=off for this transaction only: if the index is missing or
    // unusable the plan shows a seq scan instead of quietly passing on a mention of the name.
    String plan =
        transactionTemplate.execute(
            status -> {
              jdbcTemplate.execute("SET LOCAL enable_seqscan = off");
              return String.join(
                  "\n",
                  jdbcTemplate.queryForList("EXPLAIN (FORMAT TEXT) " + sql, String.class));
            });

    // Node-level: the delete's scan reads the index itself (not just a mention of its name).
    assertThat(plan)
        .containsPattern(
            "(Index Scan using|Index Only Scan using|Bitmap Index Scan on)"
                + " idx_hc_record_hr_end_time\\b");
    assertThat(plan).doesNotContainPattern("Seq Scan on hc_record");

    // Definition: the index is partial on HEART_RATE, so removing the predicate fails here.
    String indexDef =
        jdbcClient
            .sql("SELECT pg_get_indexdef('idx_hc_record_hr_end_time'::regclass)")
            .query(String.class)
            .single();
    assertThat(indexDef)
        .contains("(end_time)")
        // pg_get_indexdef renders the predicate as ((record_type)::text = 'HEART_RATE'::text).
        .containsPattern("WHERE .*record_type.*'HEART_RATE'");
  }

  private void postHeartRate(String body) throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());
  }

  private int hrRollupCount(UUID userId, LocalDate date) {
    return jdbcClient
        .sql(
            "SELECT COUNT(*) FROM health_daily_rollup"
                + " WHERE user_id = :u AND metric = 'HR' AND local_date = :d")
        .param("u", userId)
        .param("d", date)
        .query(Integer.class)
        .single();
  }

  private int hrRollupSampleCount(UUID userId, LocalDate date) {
    return jdbcClient
        .sql(
            "SELECT value_count FROM health_daily_rollup"
                + " WHERE user_id = :u AND metric = 'HR' AND local_date = :d")
        .param("u", userId)
        .param("d", date)
        .query(Integer.class)
        .single();
  }

  private static String at(LocalDate date, int hour, int minute) {
    return date.atTime(hour, minute).toInstant(ZoneOffset.UTC).toString();
  }

  /** 90 days of one 200-sample HEART_RATE envelope per day, all at +00:00. */
  private void seedNinetyDaysOfHeartRate(UUID userId) {
    jdbcClient
        .sql(
            """
            INSERT INTO hc_record (user_id, hc_record_id, record_type, start_time, end_time,
                                   start_offset_sec, end_offset_sec, local_date, data_origin,
                                   last_modified, received_at)
            SELECT :u, 'seed-' || g, 'HEART_RATE',
                   ((CURRENT_DATE - g)::timestamp AT TIME ZONE 'UTC') + interval '9 hours',
                   ((CURRENT_DATE - g)::timestamp AT TIME ZONE 'UTC') + interval '12 hours 19 minutes',
                   0, 0, CURRENT_DATE - g, 'test', now(), now()
            FROM generate_series(1, 90) AS g
            """)
        .param("u", userId)
        .update();
    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT r.user_id, r.start_time + (k * interval '1 minute'), r.id, 70
            FROM hc_record r
            CROSS JOIN generate_series(0, 199) AS k
            WHERE r.user_id = :u
            """)
        .param("u", userId)
        .update();
    jdbcClient.sql("ANALYZE hc_heart_rate_sample").update();
    jdbcClient.sql("ANALYZE hc_record").update();
  }

  /** Replaces each '?' in order with the given SQL literal. */
  private static String withLiterals(String sql, List<String> literals) {
    StringBuilder out = new StringBuilder();
    int next = 0;
    for (char c : sql.toCharArray()) {
      if (c == '?') {
        out.append(literals.get(next++));
      } else {
        out.append(c);
      }
    }
    if (next != literals.size()) {
      throw new IllegalArgumentException("expected " + next + " placeholders, got " + literals.size());
    }
    return out.toString();
  }

  /**
   * Heap rows read from the heart-rate sample table, summed as rows * loops over its scan nodes.
   * Bitmap Index Scan nodes are skipped: they count index entries, not rows fetched from the table.
   */
  private static long samplesTouched(String plan) {
    long total = 0;
    for (String line : plan.split("\n")) {
      if (line.contains("Bitmap Index Scan")) {
        continue;
      }
      Matcher m = PLAN_ACTUAL_ROWS.matcher(line);
      if (m.find()) {
        total += Math.round(Double.parseDouble(m.group(1)) * Long.parseLong(m.group(2)));
      }
    }
    return total;
  }

  // ---- "no data" is a value: a null device total ends a day as empty -----------------------

  @Test
  void nullTotalLaterMakesTheDayNoDataNotTheOldNumber() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    postTotals(d, "8000", Instant.now().minus(60, ChronoUnit.MINUTES));
    assertThat(rollupValue("STEPS", d)).isEqualByComparingTo("8000");

    postTotals(d, "null", Instant.now().minus(10, ChronoUnit.MINUTES));

    assertThat(storedTotalIsNull(d)).isTrue();
    // Empty state: no rollup row at all, so the read API serves null for this day.
    assertThat(rollupValue("STEPS", d)).isNull();
  }

  @Test
  void nullDeviceRowBeatsNonEmptyRawRollup() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    postRawSteps(d, "s-raw", 3000);
    assertThat(rollupValue("STEPS", d)).isEqualByComparingTo("3000");

    postTotals(d, "null", Instant.now().minus(5, ChronoUnit.MINUTES));

    // The device row (null) wins by presence: the raw 3000 must not come back.
    assertThat(rollupValue("STEPS", d)).isNull();
  }

  @Test
  void negativeDailyTotalIsRejectedEvenWhenNullIsAllowed() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[],"dailyTotals":[{"date":"%s","value":-1}],
                     "totalsReadAt":"%s"}
                    """
                        .formatted(d, Instant.now().minus(1, ChronoUnit.MINUTES))))
        .andExpect(status().isBadRequest());
  }

  @Test
  void staleNullLosesToNewerNumber() throws Exception {
    LocalDate d = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    postTotals(d, "8000", Instant.now().minus(10, ChronoUnit.MINUTES));

    MvcResult stale = postTotals(d, "null", Instant.now().minus(60, ChronoUnit.MINUTES));

    assertThat(storedTotal(d)).isEqualByComparingTo("8000");
    assertThat(stale.getResponse().getContentAsString()).contains("\"supersededDailyTotals\":[\"" + d + "\"]");
    assertThat(rollupValue("STEPS", d)).isEqualByComparingTo("8000");
  }

  /** True when the device row exists and its value is null ("no data"). */
  private boolean storedTotalIsNull(LocalDate d) {
    Integer nulls = jdbcClient
        .sql("SELECT COUNT(*) FROM hc_device_daily_total WHERE user_id = :u AND metric = 'STEPS'"
            + " AND local_date = :d AND value_sum IS NULL")
        .param("u", USER_A)
        .param("d", d)
        .query(Integer.class)
        .single();
    return nulls == 1;
  }

  private BigDecimal rollupValue(String metric, LocalDate d) {
    return jdbcClient
        .sql("SELECT value_sum FROM health_daily_rollup WHERE user_id = :u AND metric = :m AND local_date = :d")
        .param("u", USER_A)
        .param("m", metric)
        .param("d", d)
        .query((rs, n) -> rs.getBigDecimal(1))
        .optional()
        .orElse(null);
  }

  private void postRawSteps(LocalDate d, String id, long count) throws Exception {
    Instant t = d.atTime(9, 0).toInstant(ZoneOffset.UTC);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"zone":"UTC","upserts":[{"id":"%s","lastModified":"%s","dataOrigin":"com.google.android.apps.fitness",
                      "start":"%s","end":"%s","startOffsetSec":0,"endOffsetSec":0,"value":%d}]}
                    """
                        .formatted(id, t.plusSeconds(60), t, t.plusSeconds(60), count)))
        .andExpect(status().isOk());
  }
}
