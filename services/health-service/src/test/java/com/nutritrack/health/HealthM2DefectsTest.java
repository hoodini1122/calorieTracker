package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HcRecordRepository;
import com.nutritrack.health.service.SyncService;
import com.nutritrack.health.web.ApiExceptionHandler;
import com.nutritrack.health.web.HealthSyncController;
import com.nutritrack.health.web.SyncBatchRequest;
import com.nutritrack.health.web.SyncBatchRequest.SampleItem;
import com.nutritrack.health.web.SyncBatchRequest.UpsertItem;
import com.nutritrack.health.web.SyncBatchResponse;
import java.math.BigDecimal;
import java.sql.Array;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM2DefectsTest {

  private static final UUID DEFECT_USER = UUID.fromString("00000000-0000-0000-0000-000000000501");
  private static final UUID RACE_USER = UUID.fromString("00000000-0000-0000-0000-000000000502");
  private static final UUID LOCK_USER = UUID.fromString("80000001-0000-0000-8000-000000000503");

  @Autowired private MockMvc mockMvc;

  @Autowired private JdbcClient jdbcClient;

  @Autowired private SyncService syncService;

  @MockitoSpyBean private HcRecordRepository hcRecordRepository;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTablesAndStubToken() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();

    Jwt jwt =
        Jwt.withTokenValue("defect-token")
            .header("alg", "none")
            .subject(DEFECT_USER.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("defect-token")).thenReturn(jwt);
  }

  @Test
  void concurrentIngestsForSameHeartRateRecordReplaceSamplesAndReturnBothAffectedDates()
      throws Exception {
    LocalDate day2 = LocalDate.now(ZoneOffset.UTC).minusDays(1);
    LocalDate day1 = day2.minusDays(1);

    Instant t1Start = day2.atTime(0, 0).toInstant(ZoneOffset.UTC);
    Instant t1End = day2.atTime(0, 2).toInstant(ZoneOffset.UTC);
    Instant s1a = t1Start.plusSeconds(30);
    Instant s1b = t1Start.plusSeconds(90);

    Instant t2Start = day1.atTime(23, 55).toInstant(ZoneOffset.UTC);
    Instant t2End = day2.atTime(0, 5).toInstant(ZoneOffset.UTC);
    Instant s2a = t2Start.plusSeconds(60);
    Instant s2b = day2.atTime(0, 3).toInstant(ZoneOffset.UTC);

    Instant lm1 = Instant.now().minus(Duration.ofHours(2));
    Instant lm2 = lm1.plusSeconds(60);

    SyncBatchRequest batch1 =
        new SyncBatchRequest(
            UUID.randomUUID(),
            "UTC",
            List.of(
                new UpsertItem(
                    "hr-race",
                    lm1,
                    "com.example.watch",
                    t1Start,
                    t1End,
                    0,
                    0,
                    null,
                    null,
                    null,
                    null,
                    null,
                    List.of(new SampleItem(s1a, 61), new SampleItem(s1b, 62)),
                    null)),
            List.of());

    SyncBatchRequest batch2 =
        new SyncBatchRequest(
            UUID.randomUUID(),
            "UTC",
            List.of(
                new UpsertItem(
                    "hr-race",
                    lm2,
                    "com.example.watch",
                    t2Start,
                    t2End,
                    0,
                    0,
                    null,
                    null,
                    null,
                    null,
                    null,
                    List.of(new SampleItem(s2a, 72), new SampleItem(s2b, 73)),
                    null)),
            List.of());

    AtomicInteger findCalls = new AtomicInteger();
    CountDownLatch tx1EnteredFind = new CountDownLatch(1);
    CountDownLatch tx2EnteredFind = new CountDownLatch(1);
    CountDownLatch tx1Committed = new CountDownLatch(1);

    doAnswer(
            inv -> {
              Object result = inv.callRealMethod();
              int call = findCalls.incrementAndGet();
              if (call == 1) {
                tx1EnteredFind.countDown();
                // Bounded wait so a serialized DB-lock fix commits without deadlocking.
                tx2EnteredFind.await(1, TimeUnit.SECONDS);
              } else if (call == 2) {
                tx2EnteredFind.countDown();
                tx1Committed.await(10, TimeUnit.SECONDS);
              }
              return result;
            })
        .when(hcRecordRepository)
        .findExistingByRecordIds(eq(RACE_USER), anyList());

    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<SyncBatchResponse> f1 =
          pool.submit(() -> syncService.ingest(RACE_USER, HealthRecordType.HEART_RATE, batch1));
      assertThat(tx1EnteredFind.await(10, TimeUnit.SECONDS)).isTrue();

      Future<SyncBatchResponse> f2 =
          pool.submit(() -> syncService.ingest(RACE_USER, HealthRecordType.HEART_RATE, batch2));

      SyncBatchResponse res1;
      try {
        res1 = f1.get(15, TimeUnit.SECONDS);
      } finally {
        tx1Committed.countDown();
      }
      SyncBatchResponse res2 = f2.get(15, TimeUnit.SECONDS);

      assertThat(res1.inserted()).isEqualTo(1);
      assertThat(res2.updated()).isEqualTo(1);
      assertThat(res2.affectedDates()).containsExactlyInAnyOrder(day1, day2);

      List<SampleSnapshot> storedSamples =
          jdbcClient
              .sql(
                  """
                  SELECT sample_time, bpm
                  FROM hc_heart_rate_sample
                  WHERE user_id = :u
                  ORDER BY sample_time
                  """)
              .param("u", RACE_USER)
              .query(
                  (rs, rowNum) ->
                      new SampleSnapshot(
                          rs.getTimestamp("sample_time").toInstant(), rs.getInt("bpm")))
              .list();

      assertThat(storedSamples)
          .containsExactly(new SampleSnapshot(s2a, 72), new SampleSnapshot(s2b, 73));
    }
  }

  @Test
  void outOfWindowHeartRateSamplesAreRejectedAndLeaveNoOrphansOnUpdate() throws Exception {
    Instant start = Instant.now().truncatedTo(ChronoUnit.MILLIS).minus(Duration.ofHours(3));
    Instant end = start.plusSeconds(60);
    Instant beforeStart = start.minusSeconds(10);
    Instant inWindow = start.plusSeconds(30);
    Instant afterEnd = end.plusSeconds(10);

    String badEnvelope =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-oow",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                {"t": "%s", "bpm": 65},
                {"t": "%s", "bpm": 70},
                {"t": "%s", "bpm": 75}
              ]
            }
          ]
        }
        """
            .formatted(start, start, end, beforeStart, inWindow, afterEnd);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(badEnvelope))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected.length()").value(1))
        .andExpect(jsonPath("$.rejected[0].id").value("hr-oow"));

    Integer afterRejectCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", DEFECT_USER)
            .query(Integer.class)
            .single();
    assertThat(afterRejectCount).isZero();

    String validUpdate =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-oow",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "startOffsetSec": 0,
              "endOffsetSec": 0,
              "samples": [
                {"t": "%s", "bpm": 72}
              ]
            }
          ]
        }
        """
            .formatted(start.plusSeconds(120), start, end, inWindow);

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(validUpdate))
        .andExpect(status().isOk());

    List<SampleSnapshot> remaining =
        jdbcClient
            .sql(
                """
                SELECT sample_time, bpm
                FROM hc_heart_rate_sample
                WHERE user_id = :u
                ORDER BY sample_time
                """)
            .param("u", DEFECT_USER)
            .query(
                (rs, rowNum) ->
                    new SampleSnapshot(
                        rs.getTimestamp("sample_time").toInstant(), rs.getInt("bpm")))
            .list();
    assertThat(remaining).containsExactly(new SampleSnapshot(inWindow, 72));
  }

  @Test
  void nullUpsertElementInRequestListReturns400() throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[null]}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void nullSampleElementInRequestListReturns400() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String nullSample =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "hr-null-sample",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "samples": [null]
            }
          ]
        }
        """
            .formatted(t, t, t.plusSeconds(60));

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(nullSample))
        .andExpect(status().isBadRequest());
  }

  @Test
  void nullStageElementInRequestListReturns400() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String nullStage =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "sleep-null-stage",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "stages": [null]
            }
          ]
        }
        """
            .formatted(t, t, t.plusSeconds(3600));

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(nullStage))
        .andExpect(status().isBadRequest());
  }

  @Test
  void nulByteInStringFieldReturns400() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String nulTitle =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "ex-nul",
              "lastModified": "%s",
              "dataOrigin": "com.example.watch",
              "start": "%s",
              "end": "%s",
              "title": "run\\u00001"
            }
          ]
        }
        """
            .formatted(t, t, t.plusSeconds(60));

    mockMvc
        .perform(
            post("/api/health/sync/EXERCISE_SESSION")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(nulTitle))
        .andExpect(status().isBadRequest());
  }

  @Test
  void extremeFutureTimestampIsRejectedPerItemWhileValidItemsAreStored() throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));
    String batchWithExtremeFuture =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "ex-future-ts",
              "lastModified": "+500000-01-01T00:00:00Z",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "value": 100
            },
            {
              "id": "ex-valid-steps",
              "lastModified": "%s",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "value": 250
            }
          ]
        }
        """
            .formatted(t, t.plusSeconds(60), t, t, t.plusSeconds(60));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer defect-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(batchWithExtremeFuture))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1))
        .andExpect(jsonPath("$.rejected.length()").value(1))
        .andExpect(jsonPath("$.rejected[0].id").value("ex-future-ts"))
        .andExpect(jsonPath("$.rejected[0].reason").value("timestamp out of range"));

    List<String> storedIds =
        jdbcClient
            .sql("SELECT hc_record_id FROM hc_record WHERE user_id = :u ORDER BY hc_record_id")
            .param("u", DEFECT_USER)
            .query(String.class)
            .list();
    assertThat(storedIds).containsExactly("ex-valid-steps");
  }

  @Test
  void dataIntegrityViolationExceptionReturns400() throws Exception {
    SyncService failingSyncService = mock(SyncService.class);
    when(failingSyncService.ingest(any(), any(), any()))
        .thenThrow(new DataIntegrityViolationException("constraint violation"));

    MockMvc standalone =
        MockMvcBuilders.standaloneSetup(new HealthSyncController(failingSyncService))
            .setControllerAdvice(new ApiExceptionHandler())
            .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
            .build();

    Instant t = Instant.now().minus(Duration.ofHours(1));
    String body =
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "div-1",
              "lastModified": "%s",
              "dataOrigin": "com.example.phone",
              "start": "%s",
              "end": "%s",
              "value": 10
            }
          ]
        }
        """
            .formatted(t, t, t);

    Jwt jwt =
        Jwt.withTokenValue("t")
            .header("alg", "none")
            .subject(DEFECT_USER.toString())
            .build();

    SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    try {
      standalone
          .perform(
              post("/api/health/sync/STEPS")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(body))
          .andExpect(status().isBadRequest());
    } finally {
      SecurityContextHolder.clearContext();
    }
  }

  @Test
  void concurrentIngestHoldsUserAdvisoryLockVisibleInPgLocks() throws Exception {
    long msb = LOCK_USER.getMostSignificantBits();
    long lsb = LOCK_USER.getLeastSignificantBits();
    long expectedKey1 = Integer.toUnsignedLong((int) (msb ^ (msb >>> 32)));
    long expectedKey2 = Integer.toUnsignedLong((int) (lsb ^ (lsb >>> 32)));

    Instant t = Instant.now().truncatedTo(ChronoUnit.MILLIS).minus(Duration.ofHours(2));
    SyncBatchRequest batch1 =
        new SyncBatchRequest(
            UUID.randomUUID(),
            "UTC",
            List.of(
                new UpsertItem(
                    "lock-step-1",
                    t,
                    "com.example.phone",
                    t,
                    t.plusSeconds(60),
                    0,
                    0,
                    BigDecimal.valueOf(100),
                    null,
                    null,
                    null,
                    null,
                    null,
                    null)),
            List.of());
    SyncBatchRequest batch2 =
        new SyncBatchRequest(
            UUID.randomUUID(),
            "UTC",
            List.of(
                new UpsertItem(
                    "lock-step-1",
                    t.plusSeconds(60),
                    "com.example.phone",
                    t,
                    t.plusSeconds(60),
                    0,
                    0,
                    BigDecimal.valueOf(200),
                    null,
                    null,
                    null,
                    null,
                    null,
                    null)),
            List.of());

    AtomicInteger upsertCalls = new AtomicInteger();
    AtomicInteger lockCalls = new AtomicInteger();
    CountDownLatch tx1InsideUpsert = new CountDownLatch(1);
    CountDownLatch tx2EnteringLock = new CountDownLatch(1);
    CountDownLatch releaseTx1 = new CountDownLatch(1);

    doAnswer(
            inv -> {
              if (lockCalls.incrementAndGet() == 2) {
                tx2EnteringLock.countDown();
              }
              return inv.callRealMethod();
            })
        .when(hcRecordRepository)
        .acquireUserLock(eq(LOCK_USER));

    doAnswer(
            inv -> {
              Object result = inv.callRealMethod();
              if (upsertCalls.incrementAndGet() == 1) {
                tx1InsideUpsert.countDown();
                assertThat(releaseTx1.await(10, TimeUnit.SECONDS)).isTrue();
              }
              return result;
            })
        .when(hcRecordRepository)
        .upsertBatch(eq(LOCK_USER), anyList(), any());

    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<SyncBatchResponse> f1 =
          pool.submit(() -> syncService.ingest(LOCK_USER, HealthRecordType.STEPS, batch1));
      try {
        assertThat(tx1InsideUpsert.await(10, TimeUnit.SECONDS)).isTrue();

        Future<SyncBatchResponse> f2 =
            pool.submit(() -> syncService.ingest(LOCK_USER, HealthRecordType.STEPS, batch2));
        assertThat(tx2EnteringLock.await(10, TimeUnit.SECONDS)).isTrue();

        Awaitility.await()
            .atMost(Duration.ofSeconds(5))
            .pollInterval(Duration.ofMillis(20))
            .untilAsserted(
                () -> {
                  List<AdvisoryLockRow> locks =
                      jdbcClient
                          .sql(
                              """
                              SELECT pid, granted, pg_blocking_pids(pid) AS blocking_pids
                              FROM pg_locks
                              WHERE locktype = 'advisory'
                                AND objsubid = 2
                                AND classid::bigint = :key1
                                AND objid::bigint = :key2
                              ORDER BY granted DESC, pid
                              """)
                          .param("key1", expectedKey1)
                          .param("key2", expectedKey2)
                          .query(
                              (rs, rowNum) -> {
                                Array arr = rs.getArray("blocking_pids");
                                Integer[] pids =
                                    arr == null ? new Integer[0] : (Integer[]) arr.getArray();
                                return new AdvisoryLockRow(
                                    rs.getInt("pid"), rs.getBoolean("granted"), Arrays.asList(pids));
                              })
                          .list();

                  assertThat(locks).hasSize(2);
                  AdvisoryLockRow holder = locks.get(0);
                  AdvisoryLockRow waiter = locks.get(1);
                  assertThat(holder.granted()).isTrue();
                  assertThat(waiter.granted()).isFalse();
                  assertThat(waiter.pid()).isNotEqualTo(holder.pid());
                  assertThat(waiter.blockingPids()).contains(holder.pid());
                });

        releaseTx1.countDown();
        SyncBatchResponse res1 = f1.get(10, TimeUnit.SECONDS);
        SyncBatchResponse res2 = f2.get(10, TimeUnit.SECONDS);
        assertThat(res1.inserted()).isEqualTo(1);
        assertThat(res2.updated()).isEqualTo(1);
      } finally {
        releaseTx1.countDown();
      }
    }
  }

  private record AdvisoryLockRow(int pid, boolean granted, List<Integer> blockingPids) {}

  private record SampleSnapshot(Instant t, int bpm) {}
}
