package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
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
import org.springframework.test.web.servlet.ResultActions;

/**
 * Ordering of device-pushed daily totals. A batch carries one read time ({@code totalsReadAt}) for
 * all its totals; a stored total may only be replaced by a capture that is not older, and a future
 * (fast device clock) read time is clamped to receipt time so it cannot pin the row ahead of the
 * device's later honest reads.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3DeviceTotalOrderingTest {

  private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-000000000901");
  private static final String TOKEN = "m3-ordering-token";

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void cleanTablesAndStubToken() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();

    Jwt jwt =
        Jwt.withTokenValue(TOKEN)
            .header("alg", "none")
            .subject(USER.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode(TOKEN)).thenReturn(jwt);
  }

  // --- a fast device clock (future totalsReadAt) must not pin the row ahead of later reads ---

  @Test
  void futureTotalsReadAtFromFastClockIsClampedToReceiptAndLaterHonestCorrectionApplies()
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);

    // Device clock runs 2h fast (inside the PT24H skew allowance): stamped in the future.
    postTotals(day, "1000", Instant.now().plus(2, ChronoUnit.HOURS))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));

    Instant capturedAfterFastClock = capturedAt(day);
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("1000"));

    // The device clock is corrected and the device re-reads at real time: that honest read must
    // win, even though the bogus stamp was far in the future. If the future stamp had been stored
    // as-is this batch would be reported superseded and the day would stay pinned at 1000 for the
    // next two hours.
    Instant honestReadAfterCorrection = Instant.now();
    postTotals(day, "800", honestReadAfterCorrection)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("800"));
    assertDailySum(day, 800);

    // And the future stamp itself is clamped to receipt time, not stored.
    assertThat(capturedAfterFastClock)
        .as("captured_at must be clamped to receipt time, not the device's future read time")
        .isBeforeOrEqualTo(Instant.now());
    assertThat(capturedAt(day))
        .as("the honest correction replaces the capture time")
        .isAfter(capturedAfterFastClock);
  }

  // --- an equal read time is applied, not treated as stale (device retry after a reconnect) ---

  @Test
  void identicalReadTimeIsAppliedAndNotReportedSuperseded() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(6);
    Instant read = Instant.now().truncatedTo(ChronoUnit.SECONDS).minus(4, ChronoUnit.HOURS);

    postTotals(day, "700", read).andExpect(status().isOk());

    postTotals(day, "650", read)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("650"));
    assertThat(capturedAt(day)).isEqualTo(read);
  }

  // --- two devices alternating for one day, with read times interleaved out of delivery order ---

  @Test
  void interleavedDeviceReadTimesKeepNewestCaptureAndApplyLaterDownwardCorrection()
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    Instant deviceOneEarlyRead = now.minus(3, ChronoUnit.HOURS);
    Instant deviceTwoRead = now.minus(1, ChronoUnit.HOURS);
    Instant deviceOneLateDeliveryOfOlderRead = now.minus(2, ChronoUnit.HOURS);
    Instant deviceOneLaterDownwardRead = now.minus(30, ChronoUnit.MINUTES);

    // Device one, first read.
    postTotals(day, "1000", deviceOneEarlyRead).andExpect(status().isOk());
    assertThat(capturedAt(day)).isEqualTo(deviceOneEarlyRead);
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("1000"));

    // Device two reads the same day later: newest capture wins.
    postTotals(day, "900", deviceTwoRead).andExpect(status().isOk());
    assertThat(capturedAt(day)).isEqualTo(deviceTwoRead);
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("900"));

    // Device one's older read arrives late: accepted as a request, but it must not overwrite.
    postTotals(day, "500", deviceOneLateDeliveryOfOlderRead)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals[0]").value(day.toString()))
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(1));
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("900"));
    assertThat(capturedAt(day)).isEqualTo(deviceTwoRead);
    assertDailySum(day, 900);

    // A later read that really does correct the total downwards must apply.
    postTotals(day, "850", deviceOneLaterDownwardRead)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));
    assertThat(valueSum(day)).isEqualByComparingTo(new BigDecimal("850"));
    assertThat(capturedAt(day)).isEqualTo(deviceOneLaterDownwardRead);
    assertDailySum(day, 850);
  }

  // --- per-date ordering inside one batch (one stale date must not block the other) ---

  @Test
  void mixedBatchOnlyLeavesStaleDatesUnchangedAndReportsThem() throws Exception {
    LocalDate staleDay = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    LocalDate freshDay = LocalDate.now(ZoneOffset.UTC).minusDays(5);
    Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);

    postTotals(staleDay, "100", now.minus(5, ChronoUnit.HOURS)).andExpect(status().isOk());
    postTotals(freshDay, "200", now.minus(6, ChronoUnit.HOURS)).andExpect(status().isOk());

    // Read 5h30m ago: older than staleDay's capture, newer than freshDay's.
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "totalsReadAt": "%s",
                      "dailyTotals": [
                        { "date": "%s", "value": 999 },
                        { "date": "%s", "value": 888 }
                      ]
                    }
                    """
                        .formatted(now.minus(330, ChronoUnit.MINUTES), staleDay, freshDay)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals").value(contains(staleDay.toString())));

    assertThat(valueSum(staleDay))
        .as("stale date keeps its newer capture")
        .isEqualByComparingTo(new BigDecimal("100"));
    assertThat(valueSum(freshDay))
        .as("fresh date in the same batch is written")
        .isEqualByComparingTo(new BigDecimal("888"));
    assertDailySum(staleDay, 100);
    assertDailySum(freshDay, 888);
  }

  // --- the read time is part of the batch contract ---

  @Test
  void dailyTotalsWithoutTotalsReadAtIsRejectedWhileBatchesWithoutTotalsAreUnaffected()
      throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    { "zone": "UTC", "dailyTotals": [{ "date": "%s", "value": 100 }] }
                    """
                        .formatted(day)))
        .andExpect(status().isBadRequest());

    // Explicit empty totals list and a totals-free batch both stay valid without a read time.
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    { "zone": "UTC", "dailyTotals": [] }
                    """))
        .andExpect(status().isOk());

    Instant t1 = day.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(9, 30).toInstant(ZoneOffset.UTC);
    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "upserts": [{
                        "id": "ordering-step-plain",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "value": 42
                      }]
                    }
                    """
                        .formatted(t2, t1, t2)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));
  }

  // --- helpers ---

  private ResultActions postTotals(LocalDate day, String value, Instant totalsReadAt)
      throws Exception {
    return mockMvc.perform(
        post("/api/health/sync/STEPS")
            .header("Authorization", "Bearer " + TOKEN)
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                """
                {
                  "zone": "UTC",
                  "totalsReadAt": "%s",
                  "dailyTotals": [{ "date": "%s", "value": %s }]
                }
                """
                    .formatted(totalsReadAt, day, value)));
  }

  private BigDecimal valueSum(LocalDate day) {
    return jdbcClient
        .sql(
            """
            SELECT value_sum FROM hc_device_daily_total
            WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d
            """)
        .param("u", USER)
        .param("d", day)
        .query(BigDecimal.class)
        .single();
  }

  private Instant capturedAt(LocalDate day) {
    return jdbcClient
        .sql(
            """
            SELECT captured_at FROM hc_device_daily_total
            WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d
            """)
        .param("u", USER)
        .param("d", day)
        .query(OffsetDateTime.class)
        .single()
        .toInstant();
  }

  private void assertDailySum(LocalDate day, double expected) throws Exception {
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer " + TOKEN)
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(expected));
  }
}
