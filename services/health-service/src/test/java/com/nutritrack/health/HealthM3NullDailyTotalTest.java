package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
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

/**
 * A daily total with a null value is "no data" (Health Connect returned no bucket for that day). It
 * is a real device row: it orders against other device rows by {@code captured_at} exactly like a
 * number, it beats any raw-record rollup for that day, and a winning null leaves the day empty
 * rather than showing a stale number or a raw total.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3NullDailyTotalTest {

  private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-000000000911");
  private static final String TOKEN = "m3-null-total-token";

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

  // --- 1. accepted, stored as no-data instead of a number, and the day reads empty ---

  @Test
  void nullValueIsAcceptedStoredAsNoDataAndTheDayReadsEmpty() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(2);
    Instant read = Instant.now().truncatedTo(ChronoUnit.SECONDS).minus(3, ChronoUnit.HOURS);

    postTotal(day, null, read)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));

    assertThat(deviceRowValues(day))
        .as("a no-data day is a device row with a null value, not a missing row")
        .hasSize(1);
    assertThat(deviceRowValues(day).get(0)).isNull();
    assertThat(capturedAt(day))
        .as("no-data is ordered by the same capture time as a number")
        .isEqualTo(read);
    assertDayHasNoRollupRow(day);
    assertDailySumAbsent(day);
  }

  // --- 2. 8000 -> null ends the day, and the null also beats a raw-record rollup ---

  @Test
  void nullEndsADayThatHadANumberAndAlsoBeatsTheRawRecordRollup() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(3);
    Instant t1 = day.atTime(9, 0).toInstant(ZoneOffset.UTC);
    Instant t2 = day.atTime(9, 30).toInstant(ZoneOffset.UTC);
    Instant numberRead = Instant.now().truncatedTo(ChronoUnit.SECONDS).minus(2, ChronoUnit.HOURS);
    Instant nullRead = numberRead.plus(30, ChronoUnit.MINUTES);

    // A raw record alone would roll up to 5000 ...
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
                        "id": "null-total-step",
                        "lastModified": "%s",
                        "dataOrigin": "com.fit",
                        "start": "%s",
                        "end": "%s",
                        "startOffsetSec": 0,
                        "endOffsetSec": 0,
                        "value": 5000
                      }]
                    }
                    """
                        .formatted(t2, t1, t2)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.inserted").value(1));

    // ... the device total wins with 8000 ...
    postTotal(day, "8000", numberRead).andExpect(status().isOk());
    assertThat(deviceRowValues(day).get(0)).isEqualByComparingTo(new BigDecimal("8000"));
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer " + TOKEN)
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(8000));

    // ... and a later no-data read ends the day: no number and no rollup of the raw record.
    postTotal(day, null, nullRead)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));
    assertThat(deviceRowValues(day).get(0)).isNull();
    assertDayHasNoRollupRow(day);
    assertDailySumAbsent(day);
  }

  // --- 3. ordering: a no-data entry with an older read time keeps a newer number ---

  @Test
  void nullWithOlderReadTimeDoesNotClearANewerNumber() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(4);
    Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    Instant newerRead = now.minus(1, ChronoUnit.HOURS);
    Instant olderRead = now.minus(2, ChronoUnit.HOURS);

    postTotal(day, "900", newerRead).andExpect(status().isOk());
    assertThat(capturedAt(day)).isEqualTo(newerRead);

    postTotal(day, null, olderRead)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals[0]").value(day.toString()))
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(1));

    assertThat(deviceRowValues(day).get(0))
        .as("an older no-data read must not wipe a newer number")
        .isEqualByComparingTo(new BigDecimal("900"));
    assertThat(capturedAt(day)).isEqualTo(newerRead);
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer " + TOKEN)
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").value(900));
  }

  // --- 4. ordering: an equal read time is applied, so the later delivery wins ---

  @Test
  void nullWithEqualReadTimeClearsTheNumber() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(5);
    Instant read = Instant.now().truncatedTo(ChronoUnit.SECONDS).minus(90, ChronoUnit.MINUTES);

    postTotal(day, "900", read).andExpect(status().isOk());
    postTotal(day, null, read)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.supersededDailyTotals.length()").value(0));

    assertThat(deviceRowValues(day).get(0)).isNull();
    assertDayHasNoRollupRow(day);
    assertDailySumAbsent(day);
  }

  // --- 5. a no-data entry is still a daily total, so it needs the batch read time ---

  @Test
  void nullTotalsStillRequireTotalsReadAt() throws Exception {
    LocalDate day = LocalDate.now(ZoneOffset.UTC).minusDays(1);

    mockMvc
        .perform(
            post("/api/health/sync/STEPS")
                .header("Authorization", "Bearer " + TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {
                      "zone": "UTC",
                      "dailyTotals": [{ "date": "%s", "value": null }]
                    }
                    """
                        .formatted(day)))
        .andExpect(status().isBadRequest());

    // Negative values are still invalid, null value or not.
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
                      "dailyTotals": [{ "date": "%s", "value": -1 }]
                    }
                    """
                        .formatted(Instant.now().minus(1, ChronoUnit.HOURS), day)))
        .andExpect(status().isBadRequest());
  }

  // --- helpers ---

  private org.springframework.test.web.servlet.ResultActions postTotal(
      LocalDate day, String valueJson, Instant totalsReadAt) throws Exception {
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
                    .formatted(totalsReadAt, day, valueJson)));
  }

  /** The stored value_sum for the day; one element, which may be null for a no-data row. */
  private List<BigDecimal> deviceRowValues(LocalDate day) {
    return jdbcClient
        .sql(
            """
            SELECT value_sum FROM hc_device_daily_total
            WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d
            """)
        .param("u", USER)
        .param("d", day)
        .query(BigDecimal.class)
        .list();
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

  private void assertDayHasNoRollupRow(LocalDate day) {
    Integer rows =
        jdbcClient
            .sql(
                """
                SELECT COUNT(*) FROM health_daily_rollup
                WHERE user_id = :u AND metric = 'STEPS' AND local_date = :d
                """)
            .param("u", USER)
            .param("d", day)
            .query(Integer.class)
            .single();
    assertThat(rows)
        .as("a winning no-data row must not leave a rollup (stale or raw) behind")
        .isZero();
  }

  private void assertDailySumAbsent(LocalDate day) throws Exception {
    mockMvc
        .perform(
            get("/api/health/daily")
                .header("Authorization", "Bearer " + TOKEN)
                .param("from", day.toString())
                .param("to", day.toString())
                .param("metrics", "STEPS"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.days[0].metrics.STEPS.sum").doesNotExist());
  }
}
