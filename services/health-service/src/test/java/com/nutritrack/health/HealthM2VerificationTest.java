package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM2VerificationTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000601");
  private static final UUID USER_EMPTY = UUID.fromString("00000000-0000-0000-0000-000000000602");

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

    stubToken("verify-token-a", USER_A);
    stubToken("verify-token-empty", USER_EMPTY);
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
  void exactAtCap1000ItemsAnd20000SamplesPassWhile1001And20001Return413() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(3));

    List<UpsertPayload> exactly1000Upserts = new ArrayList<>(1000);
    for (int i = 0; i < 1000; i++) {
      exactly1000Upserts.add(stepUpsert("cap-1000-" + i, t, t, t.plusSeconds(10), 10));
    }
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new BatchPayload("UTC", exactly1000Upserts, List.of()))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1000));

    List<UpsertPayload> mixed500Upserts = new ArrayList<>(500);
    List<String> mixed500Deletions = new ArrayList<>(500);
    for (int i = 0; i < 500; i++) {
      mixed500Upserts.add(stepUpsert("cap-mix-" + i, t, t, t.plusSeconds(10), 5));
      mixed500Deletions.add("cap-1000-" + i);
    }
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    objectMapper.writeValueAsString(
                        new BatchPayload("UTC", mixed500Upserts, mixed500Deletions))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(500))
        .andExpect(jsonPath("$.deleted").value(500));

    mixed500Deletions.add("cap-1000-500");
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    objectMapper.writeValueAsString(
                        new BatchPayload("UTC", mixed500Upserts, mixed500Deletions))))
        .andExpect(status().isContentTooLarge());

    String exactly20000Samples = heartRateBatch("hr-cap-20k", t, t, t.plusSeconds(60), 20000, 72);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(exactly20000Samples))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    Integer sampleCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(sampleCount).isEqualTo(20000);

    String over20000Samples = heartRateBatch("hr-cap-20001", t, t, t.plusSeconds(60), 20001, 72);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(over20000Samples))
        .andExpect(status().isContentTooLarge());
  }

  @Test
  void xmaxZeroDiscriminationReportsHonestlyAcrossInsertUpdateStaleAndConcurrentIdenticalBatches()
      throws Exception {
    Instant t1 = Instant.now().minus(Duration.ofHours(5));
    Instant t2 = t1.plusSeconds(60);
    Instant t0 = t1.minusSeconds(60);

    // 1. Fresh insert -> inserted=1, updated=0, skippedStale=0
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("xmax-1", t1, 100)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(0));

    // 2. Newer lastModified -> inserted=0, updated=1, skippedStale=0 (existing tuple now has xmax != 0)
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("xmax-1", t2, 200)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(1))
        .andExpect(jsonPath("$.skippedStale").value(0));

    // 3. Equal and older lastModified against already-updated row -> inserted=0, updated=0, skippedStale=1
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("xmax-1", t2, 999)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(singleStepBatch("xmax-1", t0, 50)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(1));

    BigDecimal stored =
        jdbcClient
            .sql("SELECT value_a FROM hc_record WHERE user_id = :u AND hc_record_id = 'xmax-1'")
            .param("u", USER_A)
            .query(BigDecimal.class)
            .single();
    assertThat(stored).isEqualByComparingTo("200");

    // 4. Two concurrent identical batches for a new record -> exactly 1 inserted, 0 updated, 1 skippedStale
    String identicalBatch = singleStepBatch("xmax-conc-1", t1, 333);
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch go = new CountDownLatch(1);
    ExecutorService pool = Executors.newFixedThreadPool(2);
    try {
      Future<JsonNode> f1 =
          pool.submit(
              () -> {
                ready.countDown();
                go.await(5, TimeUnit.SECONDS);
                MvcResult res =
                    mockMvc
                        .perform(
                            post("/api/health/sync/STEPS")
                                .header("Authorization", "Bearer verify-token-a")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(identicalBatch))
                        .andReturn();
                assertThat(res.getResponse().getStatus()).isEqualTo(200);
                return objectMapper.readTree(res.getResponse().getContentAsString());
              });
      Future<JsonNode> f2 =
          pool.submit(
              () -> {
                ready.countDown();
                go.await(5, TimeUnit.SECONDS);
                MvcResult res =
                    mockMvc
                        .perform(
                            post("/api/health/sync/STEPS")
                                .header("Authorization", "Bearer verify-token-a")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(identicalBatch))
                        .andReturn();
                assertThat(res.getResponse().getStatus()).isEqualTo(200);
                return objectMapper.readTree(res.getResponse().getContentAsString());
              });

      assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
      go.countDown();
      JsonNode r1 = f1.get(10, TimeUnit.SECONDS);
      JsonNode r2 = f2.get(10, TimeUnit.SECONDS);

      assertThat(r1.get("inserted").asInt() + r2.get("inserted").asInt()).isEqualTo(1);
      assertThat(r1.get("updated").asInt() + r2.get("updated").asInt()).isZero();
      assertThat(r1.get("skippedStale").asInt() + r2.get("skippedStale").asInt()).isEqualTo(1);
    } finally {
      pool.shutdownNow();
    }

    Integer rows =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_record WHERE user_id = :u AND hc_record_id = 'xmax-conc-1'")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(rows).isEqualTo(1);
  }

  @Test
  void boundaryAndHostileInputsEmptyBatchUnknownTypeMismatchedZoneDstSleepFutureLastModifiedAndEmptyUser()
      throws Exception {
    // User with no rows gets empty status
    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer verify-token-empty"))
        .andExpect(status().isOk())
        .andExpect(content().json("[]"));

    // Empty batch -> 200, all zeros, no hc_sync_state row created
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-empty")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(0))
        .andExpect(jsonPath("$.deleted").value(0))
        .andExpect(jsonPath("$.deletedUnknown").value(0))
        .andExpect(jsonPath("$.rejected.length()").value(0))
        .andExpect(jsonPath("$.affectedDates.length()").value(0));

    Integer emptyUserState =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_sync_state WHERE user_id = :u")
            .param("u", USER_EMPTY)
            .query(Integer.class)
            .single();
    assertThat(emptyUserState).isZero();

    // Unknown {type} -> 400
    mockMvc
        .perform(
            post("/api/health/sync/BLOOD_GLUCOSE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    // Lowercase {type} -> 200
    mockMvc
        .perform(
            post("/api/health/sync/steps")
                .header("Authorization", "Bearer verify-token-empty")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[\"missing-id\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(0))
        .andExpect(jsonPath("$.deletedUnknown").value(1));

    // Valid batch zone mismatched against explicit record offset: record offset wins
    // 2026-12-17T16:00:00Z is 11:00 Dec 17 in America/New_York (-05:00) vs 01:00 Dec 18 in +09:00 (32400s)
    Instant instant = Instant.parse("2026-12-17T16:00:00Z");
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "America/New_York",
                      "upserts": [{
                        "id": "offset-wins-1",
                        "lastModified": "%s",
                        "dataOrigin": "com.example.watch",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 32400,
                        "endOffsetSec": 32400,
                        "value": 420
                      }]
                    }
                    """
                        .formatted(instant, instant, instant.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.affectedDates[0]").value("2026-12-18"));

    LocalDate offsetWinsDate =
        jdbcClient
            .sql("SELECT local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'offset-wins-1'")
            .param("u", USER_A)
            .query(LocalDate.class)
            .single();
    assertThat(offsetWinsDate).isEqualTo(LocalDate.of(2026, 12, 18));

    // DST-crossing sleep (Europe/Amsterdam spring-forward: 2026-03-28 23:00+01:00 -> 2026-03-29 07:00+02:00)
    Instant springSleepStart = Instant.parse("2026-03-28T22:00:00Z");
    Instant springSleepEnd = Instant.parse("2026-03-29T05:00:00Z");
    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "Europe/Amsterdam",
                      "upserts": [
                        {
                          "id": "sleep-dst-explicit",
                          "lastModified": "%s",
                          "dataOrigin": "com.example.watch",
                          "start": "%s",
                          "end": "%s",
                          "startOffsetSec": 3600,
                          "endOffsetSec": 7200
                        },
                        {
                          "id": "sleep-dst-fallback",
                          "lastModified": "%s",
                          "dataOrigin": "com.example.watch",
                          "start": "%s",
                          "end": "%s",
                          "startOffsetSec": null,
                          "endOffsetSec": null
                        }
                      ]
                    }
                    """
                        .formatted(
                            springSleepEnd,
                            springSleepStart,
                            springSleepEnd,
                            springSleepEnd,
                            springSleepStart,
                            springSleepEnd)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(2));

    List<LocalDate> sleepDates =
        jdbcClient
            .sql(
                """
                SELECT local_date FROM hc_record
                WHERE user_id = :u AND hc_record_id IN ('sleep-dst-explicit', 'sleep-dst-fallback')
                ORDER BY hc_record_id
                """)
            .param("u", USER_A)
            .query(LocalDate.class)
            .list();
    assertThat(sleepDates).containsExactly(LocalDate.of(2026, 3, 29), LocalDate.of(2026, 3, 29));

    // Autumn fall-back DST sleep (Europe/Amsterdam: 2026-10-24 23:00+02:00 -> 2026-10-25 07:00+01:00)
    Instant autumnSleepStart = Instant.parse("2026-10-24T21:00:00Z");
    Instant autumnSleepEnd = Instant.parse("2026-10-25T06:00:00Z");
    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "Europe/Amsterdam",
                      "upserts": [{
                        "id": "sleep-dst-autumn",
                        "lastModified": "%s",
                        "dataOrigin": "com.example.watch",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": null,
                        "endOffsetSec": null
                      }]
                    }
                    """
                        .formatted(autumnSleepEnd, autumnSleepStart, autumnSleepEnd)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.affectedDates[0]").value("2026-10-25"));

    // lastModified in the future (48h ahead) with valid start (1h ago) -> accepted per plan 4.3
    Instant validStart = Instant.now().minus(Duration.ofHours(1));
    Instant futureLastModified = Instant.now().plus(Duration.ofHours(48));
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "future-lm-1",
                        "lastModified": "%s",
                        "dataOrigin": "com.example.phone",
                        "start": "%s",
                        "end": "%s",
                        "value": 150
                      }]
                    }
                    """
                        .formatted(futureLastModified, validStart, validStart.plusSeconds(30))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));
  }

  @Test
  void duplicateHcRecordIdsInsideSameBatchResolveToNewestLastModified() throws Exception {
    Instant t1 = Instant.now().minus(Duration.ofHours(5));
    Instant t2 = t1.plusSeconds(60);
    Instant t3 = t2.plusSeconds(60);
    Instant t0 = t1.minusSeconds(60);

    // 1. Older then newer in same batch -> 1 inserted, 1 skippedStale, newer value stored
    String olderThenNewer =
        objectMapper.writeValueAsString(
            new BatchPayload(
                "UTC",
                List.of(
                    stepUpsert("dup-1", t1, t1.minusSeconds(30), t1, 100),
                    stepUpsert("dup-1", t2, t1.minusSeconds(30), t1, 250)),
                List.of()));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(olderThenNewer))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(1));

    BigDecimal valAfterFirst =
        jdbcClient
            .sql("SELECT value_a FROM hc_record WHERE user_id = :u AND hc_record_id = 'dup-1'")
            .param("u", USER_A)
            .query(BigDecimal.class)
            .single();
    assertThat(valAfterFirst).isEqualByComparingTo("250");

    // 2. Newer then older in same batch against existing t2 -> picks t3, skips t0 -> updated=1, skippedStale=1
    String newerThenOlderAgainstDb =
        objectMapper.writeValueAsString(
            new BatchPayload(
                "UTC",
                List.of(
                    stepUpsert("dup-1", t3, t1.minusSeconds(30), t1, 400),
                    stepUpsert("dup-1", t0, t1.minusSeconds(30), t1, 50)),
                List.of()));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(newerThenOlderAgainstDb))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.updated").value(1))
        .andExpect(jsonPath("$.skippedStale").value(1));

    BigDecimal valAfterSecond =
        jdbcClient
            .sql("SELECT value_a FROM hc_record WHERE user_id = :u AND hc_record_id = 'dup-1'")
            .param("u", USER_A)
            .query(BigDecimal.class)
            .single();
    assertThat(valAfterSecond).isEqualByComparingTo("400");

    // 3. Equal lastModified duplicates in same batch when both are stale against DB t3 -> updated=0, skippedStale=2
    String equalStaleBatch =
        objectMapper.writeValueAsString(
            new BatchPayload(
                "UTC",
                List.of(
                    stepUpsert("dup-1", t1, t1.minusSeconds(30), t1, 10),
                    stepUpsert("dup-1", t1, t1.minusSeconds(30), t1, 20)),
                List.of()));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(equalStaleBatch))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(0))
        .andExpect(jsonPath("$.skippedStale").value(2));
  }

  @Test
  void syncStateRemainsAccurateAfterPartialBatchesDeletions400And413() throws Exception {
    Instant t1 = Instant.now().minus(Duration.ofHours(3)).truncatedTo(ChronoUnit.MILLIS);
    Instant t2 = t1.plusSeconds(300);

    // 413 before any prior state must not create hc_sync_state row
    List<String> tooMany = new ArrayList<>(1001);
    for (int i = 0; i < 1001; i++) {
      tooMany.add("x-" + i);
    }
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new BatchPayload("UTC", List.of(), tooMany))))
        .andExpect(status().isContentTooLarge());

    Integer stateCountBefore =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_sync_state WHERE user_id = :u AND record_type = 'STEPS'")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(stateCountBefore).isZero();

    // Partial batch: 1 rejected (negative), 1 valid -> record_count = 1, latest_end_time = t2
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    objectMapper.writeValueAsString(
                        new BatchPayload(
                            "UTC",
                            List.of(
                                stepUpsert("bad-neg", t1, t1, t1.plusSeconds(60), -1),
                                stepUpsert("good-1", t1, t1, t2, 500)),
                            List.of()))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.rejected.length()").value(1));

    Map<String, Object> stateAfterPartial =
        jdbcClient
            .sql(
                """
                SELECT last_batch_at, latest_end_time, record_count
                FROM hc_sync_state
                WHERE user_id = :u AND record_type = 'STEPS'
                """)
            .param("u", USER_A)
            .query()
            .singleRow();
    Instant recordedBatchAt = ((Timestamp) stateAfterPartial.get("last_batch_at")).toInstant();
    Instant recordedLatestEnd = ((Timestamp) stateAfterPartial.get("latest_end_time")).toInstant();
    assertThat(((Number) stateAfterPartial.get("record_count")).longValue()).isEqualTo(1L);
    assertThat(recordedLatestEnd).isEqualTo(t2);

    // Subsequent 413 and 400 must not move hc_sync_state
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new BatchPayload("UTC", List.of(), tooMany))))
        .andExpect(status().isContentTooLarge());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"Invalid/Zone\",\"upserts\":[]}"))
        .andExpect(status().isBadRequest());

    Map<String, Object> stateAfterErrors =
        jdbcClient
            .sql(
                """
                SELECT last_batch_at, latest_end_time, record_count
                FROM hc_sync_state
                WHERE user_id = :u AND record_type = 'STEPS'
                """)
            .param("u", USER_A)
            .query()
            .singleRow();
    assertThat(((Timestamp) stateAfterErrors.get("last_batch_at")).toInstant())
        .isEqualTo(recordedBatchAt);
    assertThat(((Timestamp) stateAfterErrors.get("latest_end_time")).toInstant())
        .isEqualTo(t2);
    assertThat(((Number) stateAfterErrors.get("record_count")).longValue()).isEqualTo(1L);

    // Deleting last record updates record_count to 0 and latest_end_time to null
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[\"good-1\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1))
        .andExpect(jsonPath("$.affectedDates[0]").value(t1.atOffset(ZoneOffset.UTC).toLocalDate().toString()));

    Map<String, Object> stateAfterDelete =
        jdbcClient
            .sql(
                """
                SELECT latest_end_time, record_count
                FROM hc_sync_state
                WHERE user_id = :u AND record_type = 'STEPS'
                """)
            .param("u", USER_A)
            .query()
            .singleRow();
    assertThat(stateAfterDelete.get("latest_end_time")).isNull();
    assertThat(((Number) stateAfterDelete.get("record_count")).longValue()).isZero();
  }

  @Test
  void allTwelveRecordTypesPersistCanonicalColumnsForM3RollupsAndReads() throws Exception {
    Instant t = Instant.parse("2026-12-16T10:00:00Z");

    // 1. DISTANCE
    postSimple("DISTANCE", "dist-1", t, t.plusSeconds(600), "1523.5", null, null, null, null);
    // 2. ACTIVE_CALORIES
    postSimple("ACTIVE_CALORIES", "kcal-1", t, t.plusSeconds(600), "142.2", null, null, null, null);
    // 3. EXERCISE_SESSION
    postSimple("EXERCISE_SESSION", "ex-1", t, t.plusSeconds(1800), null, null, 56, null, "Morning Run");
    // 4. HRV_RMSSD
    postSimple("HRV_RMSSD", "hrv-1", t, t, "48.6", null, null, null, null);
    // 5. OXYGEN_SATURATION
    postSimple("OXYGEN_SATURATION", "spo2-1", t, t, "98.5", null, null, null, null);
    // 6. RESPIRATORY_RATE
    postSimple("RESPIRATORY_RATE", "rr-1", t, t, "15.0", null, null, null, null);
    // 7. BLOOD_PRESSURE (value=systolic, value2=diastolic, subtype=bodyPosition, location=measurementLocation)
    postSimple("BLOOD_PRESSURE", "bp-1", t, t, "122", "78", 2, 1, null);
    // 8. BODY_TEMPERATURE
    postSimple("BODY_TEMPERATURE", "temp-1", t, t, "36.7", null, null, 3, null);
    // 9. RESTING_HEART_RATE
    postSimple("RESTING_HEART_RATE", "rhr-1", t, t, "54", null, null, null, null);
    // 10. STEPS
    postSimple("STEPS", "steps-1", t, t.plusSeconds(60), "350", null, null, null, null);
    // 11. HEART_RATE
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("hr-all-1", t, t, t.plusSeconds(60), 2, 72)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));
    // 12. SLEEP_SESSION + cascade delete verification
    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "sleep-all-1",
                        "lastModified": "%s",
                        "dataOrigin": "com.example.watch",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "title": "Night Sleep",
                        "stages": [
                          {"start": "%s", "end": "%s", "stage": 4}
                        ]
                      }]
                    }
                    """
                        .formatted(
                            t.plusSeconds(3600), t, t.plusSeconds(3600), t, t.plusSeconds(1800))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    Map<String, Object> bpRow =
        jdbcClient
            .sql(
                "SELECT value_a, value_b, subtype, location FROM hc_record WHERE user_id = :u AND hc_record_id = 'bp-1'")
            .param("u", USER_A)
            .query()
            .singleRow();
    assertThat((BigDecimal) bpRow.get("value_a")).isEqualByComparingTo("122");
    assertThat((BigDecimal) bpRow.get("value_b")).isEqualByComparingTo("78");
    assertThat(((Number) bpRow.get("subtype")).intValue()).isEqualTo(2);
    assertThat(((Number) bpRow.get("location")).intValue()).isEqualTo(1);

    Map<String, Object> exRow =
        jdbcClient
            .sql(
                "SELECT subtype, title, local_date FROM hc_record WHERE user_id = :u AND hc_record_id = 'ex-1'")
            .param("u", USER_A)
            .query()
            .singleRow();
    assertThat(((Number) exRow.get("subtype")).intValue()).isEqualTo(56);
    assertThat(exRow.get("title")).isEqualTo("Morning Run");

    // Verify sync/status reports all 12 types
    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer verify-token-a"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(12));

    // Deleting sleep session cascades hc_sleep_stage
    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[\"sleep-all-1\"]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.deleted").value(1));

    Integer remainingStages =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_sleep_stage")
            .query(Integer.class)
            .single();
    assertThat(remainingStages).isZero();
  }

  @ParameterizedTest
  @CsvSource({
    "STEPS, 0, ",
    "DISTANCE, 0, ",
    "ACTIVE_CALORIES, 0, ",
    "RESTING_HEART_RATE, 20, ",
    "RESTING_HEART_RATE, 300, ",
    "OXYGEN_SATURATION, 50, ",
    "OXYGEN_SATURATION, 100, ",
    "RESPIRATORY_RATE, 3, ",
    "RESPIRATORY_RATE, 80, ",
    "BLOOD_PRESSURE, 50, 20",
    "BLOOD_PRESSURE, 300, 200",
    "BODY_TEMPERATURE, 30, ",
    "BODY_TEMPERATURE, 45, ",
    "HRV_RMSSD, 1, ",
    "HRV_RMSSD, 500, "
  })
  void perTypeExactInclusiveBoundsAreAccepted(String type, BigDecimal value, BigDecimal value2)
      throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String body =
        objectMapper.writeValueAsString(
            new BatchPayload(
                "UTC",
                List.of(
                    new UpsertPayload(
                        "range-ok-" + type + "-" + value,
                        t,
                        "com.example.watch",
                        t,
                        t,
                        -64800,
                        64800,
                        value,
                        value2,
                        null,
                        null,
                        null,
                        null,
                        null)),
                List.of()));

    mockMvc
        .perform(
            post("/api/health/sync/" + type)
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.rejected.length()").value(0));
  }

  @ParameterizedTest
  @CsvSource({
    "STEPS, -1, , negative value",
    "DISTANCE, -0.5, , negative value",
    "ACTIVE_CALORIES, -10, , negative value",
    "RESTING_HEART_RATE, 19, , bpm out of range",
    "RESTING_HEART_RATE, 301, , bpm out of range",
    "OXYGEN_SATURATION, 49.9, , SpO2 out of range",
    "OXYGEN_SATURATION, 100.1, , SpO2 out of range",
    "RESPIRATORY_RATE, 2.9, , respiratory rate out of range",
    "RESPIRATORY_RATE, 80.1, , respiratory rate out of range",
    "BLOOD_PRESSURE, 49, 80, systolic out of range",
    "BLOOD_PRESSURE, 301, 80, systolic out of range",
    "BLOOD_PRESSURE, 120, 19, diastolic out of range",
    "BLOOD_PRESSURE, 120, 201, diastolic out of range",
    "BODY_TEMPERATURE, 29.9, , temperature out of range",
    "BODY_TEMPERATURE, 45.1, , temperature out of range",
    "HRV_RMSSD, 0.9, , HRV out of range",
    "HRV_RMSSD, 500.1, , HRV out of range"
  })
  void perTypeRangeViolationsAreRejectedPerItem(
      String type, BigDecimal value, BigDecimal value2, String expectedReason) throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String body =
        objectMapper.writeValueAsString(
            new BatchPayload(
                "UTC",
                List.of(
                    new UpsertPayload(
                        "range-bad",
                        t,
                        "com.example.watch",
                        t,
                        t,
                        0,
                        0,
                        value,
                        value2,
                        null,
                        null,
                        null,
                        null,
                        null)),
                List.of()));

    mockMvc
        .perform(
            post("/api/health/sync/" + type)
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected[0].id").value("range-bad"))
        .andExpect(jsonPath("$.rejected[0].reason").value(expectedReason));
  }

  @Test
  void itemTemporalOffsetShapeAndHeartRateShrinkClearBehaviorsHold() throws Exception {
    Instant now = Instant.now();
    Instant t = now.minus(Duration.ofHours(2));

    // end < start, start > now + 24h, offset > 18h, sleep stage end < start -> all rejected per-item
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [
                        {
                          "id": "bad-end-before-start",
                          "lastModified": "%s",
                          "dataOrigin": "com.example",
                          "start": "%s",
                          "end": "%s",
                          "value": 10
                        },
                        {
                          "id": "bad-future-start",
                          "lastModified": "%s",
                          "dataOrigin": "com.example",
                          "start": "%s",
                          "end": "%s",
                          "value": 10
                        },
                        {
                          "id": "bad-offset",
                          "lastModified": "%s",
                          "dataOrigin": "com.example",
                          "start": "%s",
                          "end": "%s",
                          "startOffsetSec": 64801,
                          "value": 10
                        }
                      ]
                    }
                    """
                        .formatted(
                            t,
                            t.plusSeconds(60),
                            t,
                            t,
                            now.plus(Duration.ofHours(25)),
                            now.plus(Duration.ofHours(26)),
                            t,
                            t,
                            t.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected.length()").value(3));

    // samples on STEPS -> 400; stages on STEPS -> 400
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "wrong-samples",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 10,
                        "samples": [{"t": "%s", "bpm": 70}]
                      }]
                    }
                    """
                        .formatted(t, t, t.plusSeconds(10), t)))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "wrong-stages",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 10,
                        "stages": [{"start": "%s", "end": "%s", "stage": 4}]
                      }]
                    }
                    """
                        .formatted(t, t, t.plusSeconds(10), t, t.plusSeconds(5))))
        .andExpect(status().isBadRequest());

    // HR envelope shrink + empty samples clear
    Instant hrStart = t;
    Instant hrEnd = t.plusSeconds(120);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("hr-shrink", t, hrStart, hrEnd, 5, 70)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    // Shrink envelope and send empty samples -> 0 samples remain
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    heartRateBatch(
                        "hr-shrink",
                        t.plusSeconds(60),
                        hrStart.plusSeconds(30),
                        hrEnd.minusSeconds(30),
                        0,
                        75)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(1));

    Integer samplesRemaining =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(samplesRemaining).isZero();
  }

  private void postSimple(
      String type,
      String id,
      Instant start,
      Instant end,
      String value,
      String value2,
      Integer subtype,
      Integer location,
      String title)
      throws Exception {
    UpsertPayload item =
        new UpsertPayload(
            id,
            end,
            "com.example.watch",
            start,
            end,
            0,
            0,
            value == null ? null : new BigDecimal(value),
            value2 == null ? null : new BigDecimal(value2),
            subtype == null ? null : subtype.shortValue(),
            location == null ? null : location.shortValue(),
            title,
            null,
            null);
    mockMvc
        .perform(
            post("/api/health/sync/" + type)
                .header("Authorization", "Bearer verify-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(new BatchPayload("UTC", List.of(item), List.of()))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));
  }

  private UpsertPayload stepUpsert(
      String id, Instant lastModified, Instant start, Instant end, int steps) {
    return new UpsertPayload(
        id,
        lastModified,
        "com.example.phone",
        start,
        end,
        0,
        0,
        BigDecimal.valueOf(steps),
        null,
        null,
        null,
        null,
        null,
        null);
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

  private record BatchPayload(String zone, List<UpsertPayload> upserts, List<String> deletions) {}

  private record UpsertPayload(
      String id,
      Instant lastModified,
      String dataOrigin,
      Instant start,
      Instant end,
      Integer startOffsetSec,
      Integer endOffsetSec,
      BigDecimal value,
      BigDecimal value2,
      Short subtype,
      Short location,
      String title,
      List<Object> samples,
      List<Object> stages) {}
}
