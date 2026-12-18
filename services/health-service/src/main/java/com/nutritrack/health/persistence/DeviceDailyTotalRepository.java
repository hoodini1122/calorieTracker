package com.nutritrack.health.persistence;

import com.nutritrack.health.domain.HealthMetric;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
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

  public void upsertTotals(
      UUID userId, HealthMetric metric, Map<LocalDate, BigDecimal> totalsByDate, Instant updatedAt) {
    if (totalsByDate.isEmpty()) {
      return;
    }
    List<Map.Entry<LocalDate, BigDecimal>> entries = List.copyOf(totalsByDate.entrySet());
    Timestamp updatedTs = Timestamp.from(updatedAt);
    jdbcTemplate.batchUpdate(
        """
        INSERT INTO hc_device_daily_total (user_id, metric, local_date, value_sum, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id, metric, local_date) DO UPDATE SET
          value_sum = EXCLUDED.value_sum,
          updated_at = EXCLUDED.updated_at
        """,
        entries,
        500,
        (ps, entry) -> {
          ps.setObject(1, userId);
          ps.setString(2, metric.name());
          ps.setDate(3, Date.valueOf(entry.getKey()));
          ps.setBigDecimal(4, entry.getValue());
          ps.setTimestamp(5, updatedTs);
        });
  }
}
