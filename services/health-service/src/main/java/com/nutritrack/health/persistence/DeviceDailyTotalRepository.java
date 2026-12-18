package com.nutritrack.health.persistence;

import com.nutritrack.health.domain.HealthMetric;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class DeviceDailyTotalRepository {

  private final JdbcTemplate jdbcTemplate;

  public DeviceDailyTotalRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  /**
   * Upserts one batch of daily totals. A row is written only if the stored {@code captured_at} is
   * not newer than {@code capturedAt}, so a late batch that was read earlier cannot overwrite a
   * newer total; an identical replay is a no-op. Returns the dates actually written; any other
   * date in {@code totalsByDate} kept its stored value.
   */
  public List<LocalDate> upsertTotals(
      UUID userId,
      HealthMetric metric,
      Map<LocalDate, BigDecimal> totalsByDate,
      Instant capturedAt,
      Instant updatedAt) {
    if (totalsByDate.isEmpty()) {
      return List.of();
    }
    List<Date> dates = new ArrayList<>(totalsByDate.size());
    List<BigDecimal> values = new ArrayList<>(totalsByDate.size());
    for (Map.Entry<LocalDate, BigDecimal> entry : totalsByDate.entrySet()) {
      dates.add(Date.valueOf(entry.getKey()));
      values.add(entry.getValue());
    }
    Timestamp capturedTs = Timestamp.from(capturedAt);
    Timestamp updatedTs = Timestamp.from(updatedAt);
    return jdbcTemplate.query(
        con -> {
          var ps =
              con.prepareStatement(
                  """
                  INSERT INTO hc_device_daily_total (user_id, metric, local_date, value_sum, updated_at, captured_at)
                  SELECT CAST(? AS uuid), CAST(? AS varchar), d.local_date, d.value_sum,
                         CAST(? AS timestamptz), CAST(? AS timestamptz)
                  FROM unnest(CAST(? AS date[]), CAST(? AS numeric[])) AS d(local_date, value_sum)
                  ON CONFLICT (user_id, metric, local_date) DO UPDATE SET
                    value_sum = EXCLUDED.value_sum,
                    updated_at = EXCLUDED.updated_at,
                    captured_at = EXCLUDED.captured_at
                  WHERE hc_device_daily_total.captured_at <= EXCLUDED.captured_at
                  RETURNING local_date
                  """);
          ps.setObject(1, userId);
          ps.setString(2, metric.name());
          ps.setTimestamp(3, updatedTs);
          ps.setTimestamp(4, capturedTs);
          ps.setArray(5, con.createArrayOf("date", dates.toArray()));
          ps.setArray(6, con.createArrayOf("numeric", values.toArray()));
          return ps;
        },
        (rs, rowNum) -> rs.getDate(1).toLocalDate());
  }
}
