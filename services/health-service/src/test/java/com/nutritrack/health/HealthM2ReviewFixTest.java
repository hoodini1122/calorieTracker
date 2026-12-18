package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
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
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM2ReviewFixTest {

  private static final UUID USER_ID = UUID.fromString("00000000-0000-0000-0000-000000000501");

  @Autowired private MockMvc mockMvc;

  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanAndStub() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();

    Jwt jwt =
        Jwt.withTokenValue("fix-token")
            .header("alg", "none")
            .subject(USER_ID.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("fix-token")).thenReturn(jwt);
  }

  @Test
  void concurrentHeartRateInsertAndUpdateSerializesAndLeavesExactSamples() throws Exception {
    Instant start = Instant.now().minus(Duration.ofHours(3));
    Instant end = start.plusSeconds(60);

    for (int iter = 0; iter < 5; iter++) {
      jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
      jdbcClient.sql("DELETE FROM hc_record").update();

      String recordId = "hr-race-" + iter;
      String batchT1 = heartRateBatch(recordId, start, start, end, 10, 70, 0);
      String batchT2 =
          heartRateBatch(recordId, start.plusSeconds(120), start, end, 5, 75, 0);

      CountDownLatch ready = new CountDownLatch(2);
      CountDownLatch go = new CountDownLatch(1);
      ExecutorService pool = Executors.newFixedThreadPool(2);
      try {
        Future<Integer> f1 =
            pool.submit(
                () -> {
                  ready.countDown();
                  go.await(5, TimeUnit.SECONDS);
                  MvcResult res =
                      mockMvc
                          .perform(
                              post("/api/health/sync/HEART_RATE")
                                  .header("Authorization", "Bearer fix-token")
                                  .contentType(MediaType.APPLICATION_JSON)
                                  .content(batchT1))
                          .andReturn();
                  return res.getResponse().getStatus();
                });
        Future<Integer> f2 =
            pool.submit(
                () -> {
                  ready.countDown();
                  go.await(5, TimeUnit.SECONDS);
                  MvcResult res =
                      mockMvc
                          .perform(
                              post("/api/health/sync/HEART_RATE")
                                  .header("Authorization", "Bearer fix-token")
                                  .contentType(MediaType.APPLICATION_JSON)
                                  .content(batchT2))
                          .andReturn();
                  return res.getResponse().getStatus();
                });

        assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
        go.countDown();
        assertThat(f1.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        assertThat(f2.get(10, TimeUnit.SECONDS)).isEqualTo(200);
      } finally {
        pool.shutdownNow();
      }

      Integer sampleCount =
          jdbcClient
              .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
              .param("u", USER_ID)
              .query(Integer.class)
              .single();
      assertThat(sampleCount).as("iteration %d", iter).isEqualTo(5);
    }
  }

  @Test
  void outOfWindowHeartRateSamplesAreRejectedWithoutStoringOrphans() throws Exception {
    Instant start = Instant.now().minus(Duration.ofHours(2));
    Instant end = start.plusSeconds(60);

    String beforeStart =
        heartRateBatch("hr-before", start, start, end, 1, 70, -10);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(beforeStart))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected[0].id").value("hr-before"))
        .andExpect(jsonPath("$.rejected[0].reason").value("sample time outside record window"));

    String afterEnd =
        heartRateBatch("hr-after", start, start, end, 1, 70, 120);
    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(afterEnd))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected[0].id").value("hr-after"))
        .andExpect(jsonPath("$.rejected[0].reason").value("sample time outside record window"));

    Integer sampleCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER_ID)
            .query(Integer.class)
            .single();
    assertThat(sampleCount).isZero();
  }

  @Test
  void nullListElementsNulBytesExtremeTimestampsAndMalformedJsonReturn400Not500()
      throws Exception {
    Instant t = Instant.now().minus(Duration.ofHours(1));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[null]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"deletions\":[null]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "hr-null-sample",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "samples": [null]
                      }]
                    }
                    """
                        .formatted(t, t, t.plusSeconds(60))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    mockMvc
        .perform(
            post("/api/health/sync/SLEEP_SESSION")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "sleep-null-stage",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "stages": [null]
                      }]
                    }
                    """
                        .formatted(t, t, t.plusSeconds(60))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "bad\\u0000id",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 10
                      }]
                    }
                    """
                        .formatted(t, t, t.plusSeconds(60))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "extreme-ts",
                        "lastModified": "+1000000000-12-31T23:59:59Z",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 10
                      }]
                    }
                    """
                        .formatted(t, t.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.rejected[0].id").value("extreme-ts"));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{not-json"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());
  }

  @Test
  void crossTypeIdReuseIsRejectedAndDuplicateDeletionsRespectCapAndAffectedDatesTrackChanges()
      throws Exception {
    LocalDate day1 = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    LocalDate day2 = day1.plusDays(1);
    Instant t1 = ZonedDateTime.of(day1, LocalTime.of(10, 0), ZoneOffset.UTC).toInstant();
    Instant t2 = ZonedDateTime.of(day2, LocalTime.of(10, 0), ZoneOffset.UTC).toInstant();

    mockMvc
        .perform(
            post("/api/health/sync/HEART_RATE")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(heartRateBatch("shared-rec", t1, t1, t1.plusSeconds(60), 2, 70, 0)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.affectedDates[0]").value(day1.toString()));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "shared-rec",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 100
                      }]
                    }
                    """
                        .formatted(t2, t2, t2.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(0))
        .andExpect(jsonPath("$.rejected[0].id").value("shared-rec"));

    // Date-moving update on STEPS returns both old and new local_date in affectedDates
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "move-step",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 100
                      }]
                    }
                    """
                        .formatted(t1, t1, t1.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.affectedDates[0]").value(day1.toString()));

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "move-step",
                        "lastModified": "%s",
                        "dataOrigin": "com.example",
                        "start": "%s",
                        "end": "%s",
                        "value": 200
                      }]
                    }
                    """
                        .formatted(t2, t2, t2.plusSeconds(60))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.updated").value(1))
        .andExpect(jsonPath("$.affectedDates[0]").value(day1.toString()))
        .andExpect(jsonPath("$.affectedDates[1]").value(day2.toString()));

    // Duplicate deletions > 1000 still return 413
    StringBuilder dupDeletions = new StringBuilder();
    for (int i = 0; i < 1001; i++) {
      if (i > 0) {
        dupDeletions.append(',');
      }
      dupDeletions.append("\"dup-del\"");
    }
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer fix-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"zone\":\"UTC\",\"upserts\":[],\"deletions\":[" + dupDeletions + "]}"))
        .andExpect(status().isContentTooLarge());
  }

  private String heartRateBatch(
      String id,
      Instant lastModified,
      Instant start,
      Instant end,
      int sampleCount,
      int bpm,
      int offsetSecondsFromStart) {
    StringBuilder samples = new StringBuilder();
    for (int i = 0; i < sampleCount; i++) {
      if (i > 0) {
        samples.append(',');
      }
      samples.append(
          """
          {"t":"%s","bpm":%d}
          """
              .formatted(start.plusSeconds(offsetSecondsFromStart).plusMillis(i), bpm));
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
}
