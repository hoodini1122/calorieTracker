package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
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
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthV5IntegrationTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000501");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-000000000502");
  private static final Instant FIXED_NOW = Instant.parse("2026-12-22T09:00:00Z");

  // Exact v5 fixture arrays from spec/fixtures.json.
  private static final int[] SAMPLE_OFFSETS_MIN = {
    0, 32, 64, 96, 127, 159, 191, 223, 255, 287, 319, 351, 382, 414, 446, 478
  };
  private static final int[] FIXTURE_HR = {
    57, 56, 53, 53, 54, 51, 52, 53, 56, 56, 54, 52, 49, 54, 56, 58
  };
  private static final int[] FIXTURE_SPO2 = {
    98, 97, 96, 97, 97, 98, 97, 96, 95, 96, 98, 97, 97, 98, 97, 98
  };
  private static final int[] FIXTURE_HRV = {
    61, 64, 62, 66, 63, 68, 64, 61, 58, 63, 65, 71, 68, 66, 63, 61
  };
  private static final double[] FIXTURE_RR = {
    13.9, 14.3, 14.0, 13.4, 13.1, 13.3, 13.6, 13.8, 13.4, 13.4, 13.7, 13.9, 13.8, 13.4, 13.2, 13.4
  };
  private static final double[] FIXTURE_TEMP = {
    36.5, 36.4, 36.3, 36.3, 36.2, 36.1, 36.3, 36.2, 36.2, 36.3, 36.4, 36.2, 36.3, 36.4, 36.3, 36.4
  };

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  private final ObjectMapper objectMapper = new ObjectMapper();

  @MockitoBean private JwtDecoder jwtDecoder;
  @MockitoBean private Clock clock;

  @BeforeEach
  void setUp() {
    when(clock.instant()).thenReturn(FIXED_NOW);
    when(clock.getZone()).thenReturn(ZoneOffset.UTC);

    stubJwt("v5-token-a", USER_A);
    stubJwt("v5-token-b", USER_B);

    for (UUID u : List.of(USER_A, USER_B)) {
      jdbcClient.sql("DELETE FROM hc_heart_rate_sample WHERE user_id = :u").param("u", u).update();
      jdbcClient.sql("DELETE FROM hc_record WHERE user_id = :u").param("u", u).update();
      jdbcClient.sql("DELETE FROM health_daily_rollup WHERE user_id = :u").param("u", u).update();
      jdbcClient.sql("DELETE FROM hc_device_daily_total WHERE user_id = :u").param("u", u).update();
      jdbcClient.sql("DELETE FROM hc_sync_state WHERE user_id = :u").param("u", u).update();
    }
  }

  private void stubJwt(String token, UUID userId) {
    Jwt jwt =
        Jwt.withTokenValue(token)
            .header("alg", "none")
            .subject(userId.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(FIXED_NOW)
            .expiresAt(FIXED_NOW.plusSeconds(3600))
            .build();
    when(jwtDecoder.decode(token)).thenReturn(jwt);
  }

  @Test
  void fixtureNightReturnsExactDurationsAveragesAndAll25Probes() throws Exception {
    Instant nightStart = Instant.parse("2026-12-21T22:06:00Z"); // 23:06 +01:00
    Instant nightEnd = Instant.parse("2026-12-22T06:04:00Z"); // 07:04 +01:00

    int[][] segments = {
      {0, 6, 1}, {6, 24, 4}, {24, 59, 5}, {59, 83, 4}, {83, 98, 6}, {98, 122, 4},
      {122, 155, 5}, {155, 190, 4}, {190, 193, 1}, {193, 218, 4}, {218, 237, 6}, {237, 268, 4},
      {268, 283, 5}, {283, 313, 4}, {313, 344, 6}, {344, 346, 1}, {346, 378, 4}, {378, 386, 5},
      {386, 413, 4}, {413, 453, 6}, {453, 473, 4}, {473, 478, 1}
    };
    StringBuilder stagesJson = new StringBuilder("[");
    for (int i = 0; i < segments.length; i++) {
      if (i > 0) stagesJson.append(',');
      stagesJson.append(
          """
          {"start":"%s","end":"%s","stage":%d}
          """
              .formatted(
                  nightStart.plusSeconds(segments[i][0] * 60L),
                  nightStart.plusSeconds(segments[i][1] * 60L),
                  segments[i][2]));
    }
    stagesJson.append(']');

    postSync(
        "SLEEP_SESSION",
        """
        {
          "zone": "Europe/Amsterdam",
          "upserts": [{
            "id": "fix-sleep",
            "lastModified": "2026-12-22T06:05:00Z",
            "dataOrigin": "com.example.ring",
            "start": "%s",
            "end": "%s",
            "startOffsetSec": 3600,
            "endOffsetSec": 3600,
            "stages": %s
          }]
        }
        """
            .formatted(nightStart, nightEnd, stagesJson));

    // Sync HR samples.
    StringBuilder hrSamples = new StringBuilder("[");
    for (int i = 0; i < SAMPLE_OFFSETS_MIN.length; i++) {
      if (i > 0) hrSamples.append(',');
      hrSamples.append(
          """
          {"t":"%s","bpm":%d}
          """
              .formatted(nightStart.plusSeconds(SAMPLE_OFFSETS_MIN[i] * 60L), FIXTURE_HR[i]));
    }
    hrSamples.append(']');
    postSync(
        "HEART_RATE",
        """
        {
          "zone": "Europe/Amsterdam",
          "upserts": [{
            "id": "fix-hr",
            "lastModified": "2026-12-22T06:05:00Z",
            "dataOrigin": "com.example.ring",
            "start": "%s",
            "end": "%s",
            "samples": %s
          }]
        }
        """
            .formatted(nightStart, nightEnd, hrSamples));

    // Sync SpO2, HRV, RR, Temp as instant records (with evening samples carrying previous local date!).
    syncScalarSeries("OXYGEN_SATURATION", "spo2", nightStart, FIXTURE_SPO2);
    syncScalarSeries("HRV_RMSSD", "hrv", nightStart, FIXTURE_HRV);
    syncScalarSeries("RESPIRATORY_RATE", "rr", nightStart, FIXTURE_RR);
    syncScalarSeries("BODY_TEMPERATURE", "temp", nightStart, FIXTURE_TEMP);

    // Sync movement sample overlapping start.
    postSync(
        "MOVEMENT",
        """
        {
          "zone": "Europe/Amsterdam",
          "upserts": [{
            "id": "fix-mov-1",
            "lastModified": "2026-12-22T06:05:00Z",
            "dataOrigin": "com.nutritrack.demo",
            "start": "2026-12-21T22:00:00Z",
            "end": "2026-12-21T22:14:00Z",
            "value": 22
          }]
        }
        """);

    MvcResult result =
        mockMvc
            .perform(
                get("/api/health/sleep/nights/2026-12-22")
                    .header("Authorization", "Bearer v5-token-a"))
            .andExpect(status().isOk())
            .andReturn();

    JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
    JsonNode night = body.get("night");
    assertThat(night.get("inBedSec").asLong()).isEqualTo(28680L);
    assertThat(night.get("asleepSec").asLong()).isEqualTo(27720L);
    assertThat(night.get("asleepBasis").asText()).isEqualTo("STAGES");
    assertThat(night.get("stageSec").get("AWAKE").asLong()).isEqualTo(960L);
    assertThat(night.get("stageSec").get("REM").asLong()).isEqualTo(6300L);
    assertThat(night.get("stageSec").get("LIGHT").asLong()).isEqualTo(15960L);
    assertThat(night.get("stageSec").get("DEEP").asLong()).isEqualTo(5460L);

    // Five vitals in exact order with exact fixture averages.
    JsonNode vitals = body.get("vitals");
    assertThat(vitals).hasSize(5);
    assertThat(vitals.get(0).get("metric").asText()).isEqualTo("HEART_RATE");
    assertThat(vitals.get(0).get("unit").asText()).isEqualTo("bpm");
    assertThat(vitals.get(0).get("avg").asDouble()).isEqualTo(54.0);
    assertThat(vitals.get(0).get("count").asInt()).isEqualTo(16);

    assertThat(vitals.get(1).get("metric").asText()).isEqualTo("OXYGEN_SATURATION");
    assertThat(vitals.get(1).get("avg").asDouble()).isEqualTo(97.0);

    assertThat(vitals.get(2).get("metric").asText()).isEqualTo("HRV_RMSSD");
    assertThat(vitals.get(2).get("avg").asDouble()).isEqualTo(64.0);

    assertThat(vitals.get(3).get("metric").asText()).isEqualTo("RESPIRATORY_RATE");
    assertThat(vitals.get(3).get("avg").asDouble()).isEqualTo(13.6);

    assertThat(vitals.get(4).get("metric").asText()).isEqualTo("BODY_TEMPERATURE");
    assertThat(vitals.get(4).get("unit").asText()).isEqualTo("°C");
    assertThat(vitals.get(4).get("avg").asDouble()).isEqualTo(36.3);

    // All 25 probes (5 sample indices x 5 metrics) at the exact probe instants.
    int[] probeIndices = {1, 4, 8, 10, 13};
    double[][] expectedProbes = {
      {56, 97, 64, 14.3, 36.4},
      {54, 97, 63, 13.1, 36.2},
      {56, 95, 58, 13.4, 36.2},
      {54, 98, 65, 13.7, 36.4},
      {54, 98, 66, 13.4, 36.4}
    };
    for (int p = 0; p < probeIndices.length; p++) {
      int idx = probeIndices[p];
      Instant expectedInstant = nightStart.plusSeconds(SAMPLE_OFFSETS_MIN[idx] * 60L);
      for (int m = 0; m < 5; m++) {
        JsonNode sample = vitals.get(m).get("samples").get(idx);
        assertThat(Instant.parse(sample.get("t").asText())).isEqualTo(expectedInstant);
        assertThat(sample.get("v").asDouble()).isEqualTo(expectedProbes[p][m]);
      }
    }

    // Movement clipped to night start.
    JsonNode movPoints = body.get("movement").get("points");
    assertThat(movPoints).hasSize(1);
    assertThat(Instant.parse(movPoints.get(0).get("start").asText())).isEqualTo(nightStart);
    assertThat(movPoints.get(0).get("v").asDouble()).isEqualTo(22.0);
  }

  @Test
  void originsDoNotAddAndFragmentsJoinOnlyWithin60Minutes() throws Exception {
    // Two apps reporting same wake date 2026-12-22: origin B has 6h total, origin A has 4h -> pick B.
    // Origin B has two fragments 40 min apart (join!) and a nap 70 min later (exclude!).
    postSync(
        "SLEEP_SESSION",
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "orig-a", "lastModified": "2026-12-22T07:00:00Z", "dataOrigin": "com.app.a",
              "start": "2026-12-22T01:00:00Z", "end": "2026-12-22T05:00:00Z"
            },
            {
              "id": "orig-b-1", "lastModified": "2026-12-22T07:00:00Z", "dataOrigin": "com.app.b",
              "start": "2026-12-22T00:00:00Z", "end": "2026-12-22T02:00:00Z"
            },
            {
              "id": "orig-b-2", "lastModified": "2026-12-22T07:00:00Z", "dataOrigin": "com.app.b",
              "start": "2026-12-22T02:40:00Z", "end": "2026-12-22T05:40:00Z"
            },
            {
              "id": "orig-b-nap", "lastModified": "2026-12-22T08:00:00Z", "dataOrigin": "com.app.b",
              "start": "2026-12-22T06:50:00Z", "end": "2026-12-22T07:50:00Z"
            }
          ]
        }
        """);

    mockMvc
        .perform(
            get("/api/health/sleep/nights")
                .header("Authorization", "Bearer v5-token-a")
                .param("from", "2026-12-21")
                .param("to", "2026-12-22"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].wakeDate").value("2026-12-21"))
        .andExpect(jsonPath("$[0].night").doesNotExist())
        .andExpect(jsonPath("$[1].wakeDate").value("2026-12-22"))
        .andExpect(jsonPath("$[1].night.dataOrigin").value("com.app.b"))
        .andExpect(jsonPath("$[1].night.sessionIds.length()").value(2))
        .andExpect(jsonPath("$[1].night.start").value("2026-12-22T00:00:00Z"))
        .andExpect(jsonPath("$[1].night.end").value("2026-12-22T05:40:00Z"))
        .andExpect(jsonPath("$[1].night.inBedSec").value(20400))
        .andExpect(jsonPath("$[1].night.asleepBasis").value("SESSION"));
  }

  @Test
  void movementSyncValidatesIntervalAndDoesNotCreateRollups() throws Exception {
    // Reject zero-length movement record.
    mockMvc
        .perform(
            post("/api/health/sync/MOVEMENT")
                .header("Authorization", "Bearer v5-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "mov-bad",
                        "lastModified": "2026-12-22T06:00:00Z",
                        "dataOrigin": "com.nutritrack.demo",
                        "start": "2026-12-22T01:00:00Z",
                        "end": "2026-12-22T01:00:00Z",
                        "value": 10
                      }]
                    }
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.rejected.length()").value(1));

    // Reject dailyTotals on MOVEMENT.
    mockMvc
        .perform(
            post("/api/health/sync/MOVEMENT")
                .header("Authorization", "Bearer v5-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "2026-12-22T06:00:00Z",
                      "dailyTotals": [{"date": "2026-12-22", "value": 10}]
                    }
                    """))
        .andExpect(status().isBadRequest());

    // Valid movement sync succeeds and writes no rollup row.
    postSync(
        "MOVEMENT",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "mov-ok",
            "lastModified": "2026-12-22T06:00:00Z",
            "dataOrigin": "com.nutritrack.demo",
            "start": "2026-12-22T01:00:00Z",
            "end": "2026-12-22T01:08:00Z",
            "value": 45
          }]
        }
        """);

    Integer rollups =
        jdbcClient
            .sql("SELECT COUNT(*) FROM health_daily_rollup WHERE user_id = :u")
            .param("u", USER_A)
            .query(Integer.class)
            .single();
    assertThat(rollups).isEqualTo(0);
  }

  @Test
  void vitalsOverviewDistinguishesLatestMorningAndSleep() throws Exception {
    // Old temperature reading 5 days before date -> still returned as latest!
    postSync(
        "BODY_TEMPERATURE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "temp-old",
            "lastModified": "2026-12-17T08:00:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-17T08:00:00Z",
            "end": "2026-12-17T08:00:00Z",
            "value": 36.6
          }]
        }
        """);

    // Sleep night 00:00 - 06:00 UTC on 2026-12-22.
    postSync(
        "SLEEP_SESSION",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "ov-sleep",
            "lastModified": "2026-12-22T06:01:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T00:00:00Z",
            "end": "2026-12-22T06:00:00Z"
          }]
        }
        """);

    // HR: 54 overnight, 70 at 07:00 (morning), 72 at 08:30 (latest + morning), 80 at 12:00 (excluded from morning).
    postSync(
        "HEART_RATE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "ov-hr",
            "lastModified": "2026-12-22T08:50:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T00:00:00Z",
            "end": "2026-12-22T08:50:00Z",
            "samples": [
              {"t": "2026-12-22T02:00:00Z", "bpm": 54},
              {"t": "2026-12-22T07:00:00Z", "bpm": 70},
              {"t": "2026-12-22T08:30:00Z", "bpm": 72}
            ]
          },
          {
            "id": "ov-hr-noon",
            "lastModified": "2026-12-22T12:00:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T12:00:00Z",
            "end": "2026-12-22T12:00:00Z",
            "samples": [{"t": "2026-12-22T12:00:00Z", "bpm": 80}]
          }]
        }
        """);

    // Resting HR must not replace HEART_RATE.
    postSync(
        "RESTING_HEART_RATE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "ov-rhr",
            "lastModified": "2026-12-22T07:00:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T06:00:00Z",
            "end": "2026-12-22T06:00:00Z",
            "value": 58
          }]
        }
        """);

    MvcResult result =
        mockMvc
            .perform(
                get("/api/health/vitals/overview")
                    .header("Authorization", "Bearer v5-token-a")
                    .param("date", "2026-12-22")
                    .param("zone", "UTC")
                    .param("days", "2"))
            .andExpect(status().isOk())
            .andReturn();

    JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
    assertThat(body.get("restingHeartRate").get("v").asDouble()).isEqualTo(58.0);

    JsonNode hr = body.get("metrics").get(0);
    assertThat(hr.get("metric").asText()).isEqualTo("HEART_RATE");
    assertThat(hr.get("latest").get("v").asDouble()).isEqualTo(80.0);
    JsonNode today = hr.get("days").get(1);
    assertThat(today.get("morning").get("v").asDouble()).isEqualTo(72.0); // 12:00 excluded
    assertThat(today.get("sleep").get("avg").asDouble()).isEqualTo(54.0);

    JsonNode temp = body.get("metrics").get(4);
    assertThat(temp.get("metric").asText()).isEqualTo("BODY_TEMPERATURE");
    assertThat(temp.get("latest").get("v").asDouble()).isEqualTo(36.6);
    assertThat(temp.get("latest").get("t").asText()).isEqualTo("2026-12-17T08:00:00Z");
    assertThat(temp.get("days").get(1).get("morning").isNull()).isTrue();
  }

  @Test
  void stressEndpointReportsStatusesAndComputesValidScores() throws Exception {
    // No night, no HRV, no HR -> NO_NIGHT for sleep, NO_HRV for awake (no baseline fields).
    mockMvc
        .perform(
            get("/api/health/stress")
                .header("Authorization", "Bearer v5-token-a")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.method").value("hrv-hr-v1"))
        .andExpect(jsonPath("$.duringSleep.status").value("NO_NIGHT"))
        .andExpect(jsonPath("$.duringSleep.average").doesNotExist())
        .andExpect(jsonPath("$.awake.status").value("NO_HRV"))
        .andExpect(jsonPath("$.awake.startBasis").value("DAY_START"))
        .andExpect(jsonPath("$.awake.baselineDays").doesNotExist());

    // Add HRV only on 2026-12-22 -> NO_HEART_RATE.
    postSync(
        "HRV_RMSSD",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "st-hrv-only",
            "lastModified": "2026-12-22T06:00:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T06:00:00Z",
            "end": "2026-12-22T06:00:00Z",
            "value": 50
          }]
        }
        """);
    mockMvc
        .perform(
            get("/api/health/stress")
                .header("Authorization", "Bearer v5-token-a")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.awake.status").value("NO_HEART_RATE"));

    // Add HR on 2026-12-22 without baseline -> CALIBRATING with baselineDays=0, requiredDays=3.
    postSync(
        "HEART_RATE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "st-hr-only",
            "lastModified": "2026-12-22T06:00:00Z",
            "dataOrigin": "com.example.ring",
            "start": "2026-12-22T06:00:00Z",
            "end": "2026-12-22T06:00:00Z",
            "samples": [{"t": "2026-12-22T06:00:00Z", "bpm": 60}]
          }]
        }
        """);
    mockMvc
        .perform(
            get("/api/health/stress")
                .header("Authorization", "Bearer v5-token-a")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.awake.status").value("CALIBRATING"))
        .andExpect(jsonPath("$.awake.baselineDays").value(0))
        .andExpect(jsonPath("$.awake.requiredDays").value(3));

    // Add 3 baseline days (2026-12-19, 20, 21), each with 8 valid 15m slots of HR=60, HRV=50 -> OK, score=35.
    for (int d = 19; d <= 21; d++) {
      LocalDate day = LocalDate.of(2026, 12, d);
      StringBuilder hrSamples = new StringBuilder("[");
      StringBuilder hrvUpserts = new StringBuilder("[");
      Instant dayStart = day.atStartOfDay(ZoneId.of("UTC")).toInstant();
      for (int s = 0; s < 8; s++) {
        Instant t = dayStart.plusSeconds(s * 900L + 60);
        if (s > 0) {
          hrSamples.append(',');
          hrvUpserts.append(',');
        }
        hrSamples.append("{\"t\":\"%s\",\"bpm\":60}".formatted(t));
        hrvUpserts.append(
            """
            {"id":"b-hrv-%d-%d","lastModified":"%s","dataOrigin":"com.example.ring","start":"%s","end":"%s","value":50}
            """
                .formatted(d, s, t, t, t));
      }
      hrSamples.append(']');
      hrvUpserts.append(']');
      postSync(
          "HEART_RATE",
          """
          {"zone":"UTC","upserts":[{"id":"b-hr-%d","lastModified":"2026-12-%dT04:00:00Z","dataOrigin":"com.example.ring","start":"%s","end":"%s","samples":%s}]}
          """
              .formatted(d, d, dayStart, dayStart.plusSeconds(8 * 900L), hrSamples));
      postSync("HRV_RMSSD", "{\"zone\":\"UTC\",\"upserts\":" + hrvUpserts + "}");
    }

    mockMvc
        .perform(
            get("/api/health/stress")
                .header("Authorization", "Bearer v5-token-a")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.awake.status").value("OK"))
        .andExpect(jsonPath("$.awake.average").value(35))
        .andExpect(jsonPath("$.awake.latest.score").value(35))
        .andExpect(jsonPath("$.awake.baselineDays").doesNotExist());
  }

  @Test
  void activityWindowProratesCaloriesPicksHighestOriginAndHandlesNulls() throws Exception {
    // Empty window -> nulls.
    mockMvc
        .perform(
            get("/api/health/activity/window")
                .header("Authorization", "Bearer v5-token-a")
                .param("from", "2026-12-22T07:00:00Z")
                .param("to", "2026-12-22T08:00:00Z"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.heartRate").doesNotExist())
        .andExpect(jsonPath("$.activeKcal").doesNotExist())
        .andExpect(jsonPath("$.exerciseSessions.length()").value(0));

    // Origin A: 1h record 06:30-07:30 with 200 kcal -> half inside [07:00, 08:00) = 100 kcal.
    // Origin B: instant record at 07:15 with 150 kcal -> wins (150 kcal).
    postSync(
        "ACTIVE_CALORIES",
        """
        {
          "zone": "UTC",
          "upserts": [
            {
              "id": "ac-a", "lastModified": "2026-12-22T08:00:00Z", "dataOrigin": "com.app.a",
              "start": "2026-12-22T06:30:00Z", "end": "2026-12-22T07:30:00Z", "value": 200
            },
            {
              "id": "ac-b", "lastModified": "2026-12-22T08:00:00Z", "dataOrigin": "com.app.b",
              "start": "2026-12-22T07:15:00Z", "end": "2026-12-22T07:15:00Z", "value": 150
            }
          ]
        }
        """);
    postSync(
        "HEART_RATE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "ac-hr", "lastModified": "2026-12-22T08:00:00Z", "dataOrigin": "com.app.b",
            "start": "2026-12-22T07:00:00Z", "end": "2026-12-22T08:00:00Z",
            "samples": [
              {"t": "2026-12-22T07:10:00Z", "bpm": 120},
              {"t": "2026-12-22T07:30:00Z", "bpm": 140},
              {"t": "2026-12-22T08:00:00Z", "bpm": 200}
            ]
          }]
        }
        """);
    postSync(
        "EXERCISE_SESSION",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "ac-ex", "lastModified": "2026-12-22T08:00:00Z", "dataOrigin": "com.app.b",
            "start": "2026-12-22T07:05:00Z", "end": "2026-12-22T07:50:00Z", "subtype": 70
          }]
        }
        """);

    mockMvc
        .perform(
            get("/api/health/activity/window")
                .header("Authorization", "Bearer v5-token-a")
                .param("from", "2026-12-22T07:00:00Z")
                .param("to", "2026-12-22T08:00:00Z"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.heartRate.avg").value(130.0)) // 08:00 excluded
        .andExpect(jsonPath("$.heartRate.count").value(2))
        .andExpect(jsonPath("$.activeKcal").value(150.0))
        .andExpect(jsonPath("$.exerciseSessions.length()").value(1));
  }

  @Test
  void userBCannotReadUserADataThroughAnyNewEndpoint() throws Exception {
    postSync(
        "SLEEP_SESSION",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "iso-sleep", "lastModified": "2026-12-22T06:00:00Z", "dataOrigin": "com.app.a",
            "start": "2026-12-22T00:00:00Z", "end": "2026-12-22T06:00:00Z"
          }]
        }
        """);
    postSync(
        "HEART_RATE",
        """
        {
          "zone": "UTC",
          "upserts": [{
            "id": "iso-hr", "lastModified": "2026-12-22T06:00:00Z", "dataOrigin": "com.app.a",
            "start": "2026-12-22T02:00:00Z", "end": "2026-12-22T02:00:00Z",
            "samples": [{"t": "2026-12-22T02:00:00Z", "bpm": 55}]
          }]
        }
        """);

    mockMvc
        .perform(
            get("/api/health/sleep/nights")
                .header("Authorization", "Bearer v5-token-b")
                .param("from", "2026-12-22")
                .param("to", "2026-12-22"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].night").doesNotExist());

    mockMvc
        .perform(
            get("/api/health/sleep/nights/2026-12-22")
                .header("Authorization", "Bearer v5-token-b"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.night").doesNotExist())
        .andExpect(jsonPath("$.vitals.length()").value(0));

    mockMvc
        .perform(
            get("/api/health/vitals/overview")
                .header("Authorization", "Bearer v5-token-b")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.metrics[0].latest").doesNotExist());

    mockMvc
        .perform(
            get("/api/health/stress")
                .header("Authorization", "Bearer v5-token-b")
                .param("date", "2026-12-22")
                .param("zone", "UTC"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.duringSleep.status").value("NO_NIGHT"));

    mockMvc
        .perform(
            get("/api/health/activity/window")
                .header("Authorization", "Bearer v5-token-b")
                .param("from", "2026-12-22T01:00:00Z")
                .param("to", "2026-12-22T03:00:00Z"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.heartRate").doesNotExist());
  }

  private void syncScalarSeries(String type, String idPrefix, Instant nightStart, int[] values)
      throws Exception {
    double[] doubles = new double[values.length];
    for (int i = 0; i < values.length; i++) {
      doubles[i] = values[i];
    }
    syncScalarSeries(type, idPrefix, nightStart, doubles);
  }

  private void syncScalarSeries(String type, String idPrefix, Instant nightStart, double[] values)
      throws Exception {
    StringBuilder upserts = new StringBuilder("[");
    for (int i = 0; i < SAMPLE_OFFSETS_MIN.length; i++) {
      Instant t = nightStart.plusSeconds(SAMPLE_OFFSETS_MIN[i] * 60L);
      if (i > 0) upserts.append(',');
      upserts.append(
          """
          {"id":"%s-%d","lastModified":"2026-12-22T06:05:00Z","dataOrigin":"com.example.ring","start":"%s","end":"%s","value":%s}
          """
              .formatted(idPrefix, i, t, t, values[i]));
    }
    upserts.append(']');
    postSync(type, "{\"zone\":\"Europe/Amsterdam\",\"upserts\":" + upserts + "}");
  }

  private void postSync(String type, String body) throws Exception {
    mockMvc
        .perform(
            post("/api/health/sync/" + type)
                .header("Authorization", "Bearer v5-token-a")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isOk());
  }
}
