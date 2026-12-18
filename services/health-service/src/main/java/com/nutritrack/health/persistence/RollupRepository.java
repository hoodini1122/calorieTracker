package com.nutritrack.health.persistence;

import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class RollupRepository {

  private final JdbcTemplate jdbcTemplate;

  public RollupRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public void recomputeActivityMaxOrigin(
      UUID userId,
      HealthRecordType recordType,
      HealthMetric metric,
      List<LocalDate> dates,
      Instant now) {
    if (dates.isEmpty()) {
      return;
    }
    deleteRollups(userId, List.of(metric), dates);

    Date[] sqlDates = toSqlDates(dates);
    Timestamp updatedTs = Timestamp.from(now);
    String sql =
        """
        WITH target_dates AS (
          SELECT unnest(?::date[]) AS local_date
        ),
        device_totals AS (
          SELECT d.local_date, d.value_sum
          FROM hc_device_daily_total d
          JOIN target_dates td ON td.local_date = d.local_date
          WHERE d.user_id = ?
            AND d.metric = ?
        ),
        origin_totals AS (
          SELECT
            r.local_date,
            r.data_origin,
            SUM(r.value_a) AS value_sum,
            MIN(r.value_a) AS value_min,
            MAX(r.value_a) AS value_max,
            COUNT(*)::int4 AS value_count
          FROM hc_record r
          JOIN target_dates td ON td.local_date = r.local_date
          WHERE r.user_id = ?
            AND r.record_type = ?
            AND r.value_a IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM device_totals dt WHERE dt.local_date = r.local_date)
          GROUP BY r.local_date, r.data_origin
        ),
        winning_origins AS (
          SELECT DISTINCT ON (local_date)
            local_date, value_sum, value_min, value_max, value_count
          FROM origin_totals
          ORDER BY local_date, value_sum DESC, data_origin ASC
        ),
        combined AS (
          SELECT
            local_date,
            value_sum,
            NULL::numeric AS value_min,
            NULL::numeric AS value_max,
            1 AS value_count
          FROM device_totals
          UNION ALL
          SELECT local_date, value_sum, value_min, value_max, value_count
          FROM winning_origins
        )
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT ?, ?, local_date, value_sum, value_min, value_max, value_count, ?
        FROM combined
        """;

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sql);
          ps.setArray(1, con.createArrayOf("date", sqlDates));
          ps.setObject(2, userId);
          ps.setString(3, metric.name());
          ps.setObject(4, userId);
          ps.setString(5, recordType.name());
          ps.setObject(6, userId);
          ps.setString(7, metric.name());
          ps.setTimestamp(8, updatedTs);
          return ps;
        });
  }

  public void recomputeSleep(UUID userId, List<LocalDate> dates, Instant now) {
    if (dates.isEmpty()) {
      return;
    }
    deleteRollups(
        userId,
        List.of(
            HealthMetric.SLEEP_MIN,
            HealthMetric.SLEEP_DEEP_MIN,
            HealthMetric.SLEEP_REM_MIN,
            HealthMetric.SLEEP_LIGHT_MIN,
            HealthMetric.SLEEP_AWAKE_MIN),
        dates);

    Date[] sqlDates = toSqlDates(dates);
    Timestamp updatedTs = Timestamp.from(now);

    String sleepMinSql =
        """
        WITH target_dates AS (
          SELECT unnest(?::date[]) AS local_date
        ),
        device_totals AS (
          SELECT d.local_date, d.value_sum
          FROM hc_device_daily_total d
          JOIN target_dates td ON td.local_date = d.local_date
          WHERE d.user_id = ?
            AND d.metric = 'SLEEP_MIN'
        ),
        origin_totals AS (
          SELECT
            r.local_date,
            r.data_origin,
            SUM(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0) AS value_sum,
            MIN(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0) AS value_min,
            MAX(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0) AS value_max,
            COUNT(*)::int4 AS value_count
          FROM hc_record r
          JOIN target_dates td ON td.local_date = r.local_date
          WHERE r.user_id = ?
            AND r.record_type = 'SLEEP_SESSION'
            AND NOT EXISTS (SELECT 1 FROM device_totals dt WHERE dt.local_date = r.local_date)
          GROUP BY r.local_date, r.data_origin
        ),
        winning_origins AS (
          SELECT DISTINCT ON (local_date)
            local_date, value_sum, value_min, value_max, value_count
          FROM origin_totals
          ORDER BY local_date, value_sum DESC, data_origin ASC
        ),
        combined AS (
          SELECT
            local_date,
            value_sum,
            NULL::numeric AS value_min,
            NULL::numeric AS value_max,
            1 AS value_count
          FROM device_totals
          UNION ALL
          SELECT local_date, value_sum, value_min, value_max, value_count
          FROM winning_origins
        )
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT ?, 'SLEEP_MIN', local_date, value_sum, value_min, value_max, value_count, ?
        FROM combined
        """;

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sleepMinSql);
          ps.setArray(1, con.createArrayOf("date", sqlDates));
          ps.setObject(2, userId);
          ps.setObject(3, userId);
          ps.setObject(4, userId);
          ps.setTimestamp(5, updatedTs);
          return ps;
        });

    String sleepStagesSql =
        """
        WITH target_dates AS (
          SELECT unnest(?::date[]) AS local_date
        ),
        origin_totals AS (
          SELECT
            r.local_date,
            r.data_origin,
            SUM(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0) AS total_min
          FROM hc_record r
          JOIN target_dates td ON td.local_date = r.local_date
          WHERE r.user_id = ?
            AND r.record_type = 'SLEEP_SESSION'
          GROUP BY r.local_date, r.data_origin
        ),
        winning_origins AS (
          SELECT DISTINCT ON (local_date) local_date, data_origin
          FROM origin_totals
          ORDER BY local_date, total_min DESC, data_origin ASC
        )
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT
          ?,
          CASE s.stage
            WHEN 5 THEN 'SLEEP_DEEP_MIN'
            WHEN 6 THEN 'SLEEP_REM_MIN'
            WHEN 4 THEN 'SLEEP_LIGHT_MIN'
            WHEN 1 THEN 'SLEEP_AWAKE_MIN'
          END AS metric,
          r.local_date,
          SUM(EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0) AS value_sum,
          MIN(EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0) AS value_min,
          MAX(EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0) AS value_max,
          COUNT(*)::int4 AS value_count,
          ?
        FROM hc_record r
        JOIN winning_origins w ON w.local_date = r.local_date AND w.data_origin = r.data_origin
        JOIN hc_sleep_stage s ON s.record_pk = r.id
        WHERE r.user_id = ?
          AND r.record_type = 'SLEEP_SESSION'
          AND s.stage IN (1, 4, 5, 6)
        GROUP BY r.local_date, s.stage
        """;

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sleepStagesSql);
          ps.setArray(1, con.createArrayOf("date", sqlDates));
          ps.setObject(2, userId);
          ps.setObject(3, userId);
          ps.setTimestamp(4, updatedTs);
          ps.setObject(5, userId);
          return ps;
        });
  }

  public void recomputeExercise(UUID userId, List<LocalDate> dates, Instant now) {
    if (dates.isEmpty()) {
      return;
    }
    deleteRollups(userId, List.of(HealthMetric.EXERCISE_MIN), dates);

    Date[] sqlDates = toSqlDates(dates);
    Timestamp updatedTs = Timestamp.from(now);
    String sql =
        """
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT
          ?,
          'EXERCISE_MIN',
          r.local_date,
          SUM(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0),
          MIN(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0),
          MAX(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0),
          COUNT(*)::int4,
          ?
        FROM hc_record r
        WHERE r.user_id = ?
          AND r.record_type = 'EXERCISE_SESSION'
          AND r.local_date = ANY(?)
        GROUP BY r.local_date
        """;

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sql);
          ps.setObject(1, userId);
          ps.setTimestamp(2, updatedTs);
          ps.setObject(3, userId);
          ps.setArray(4, con.createArrayOf("date", sqlDates));
          return ps;
        });
  }

  public void recomputeVital(
      UUID userId,
      HealthRecordType recordType,
      HealthMetric metric,
      boolean useValueB,
      List<LocalDate> dates,
      Instant now) {
    if (dates.isEmpty()) {
      return;
    }
    deleteRollups(userId, List.of(metric), dates);

    Date[] sqlDates = toSqlDates(dates);
    Timestamp updatedTs = Timestamp.from(now);
    String col = useValueB ? "r.value_b" : "r.value_a";
    String sql =
        """
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT
          ?,
          ?,
          r.local_date,
          SUM(%s),
          MIN(%s),
          MAX(%s),
          COUNT(*)::int4,
          ?
        FROM hc_record r
        WHERE r.user_id = ?
          AND r.record_type = ?
          AND r.local_date = ANY(?)
          AND %s IS NOT NULL
        GROUP BY r.local_date
        """
            .formatted(col, col, col, col);

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sql);
          ps.setObject(1, userId);
          ps.setString(2, metric.name());
          ps.setTimestamp(3, updatedTs);
          ps.setObject(4, userId);
          ps.setString(5, recordType.name());
          ps.setArray(6, con.createArrayOf("date", sqlDates));
          return ps;
        });
  }

  public void recomputeHeartRate(UUID userId, List<LocalDate> dates, Instant now) {
    if (dates.isEmpty()) {
      return;
    }
    deleteRollups(userId, List.of(HealthMetric.HR), dates);

    Date[] sqlDates = toSqlDates(dates);
    Timestamp updatedTs = Timestamp.from(now);
    String sql =
        """
        WITH sample_days AS (
          SELECT
            CASE
              WHEN r.start_offset_sec IS NOT NULL
              THEN (s.sample_time AT TIME ZONE 'UTC' + make_interval(secs => r.start_offset_sec))::date
              ELSE r.local_date
            END AS sample_date,
            s.bpm::numeric AS bpm
          FROM hc_heart_rate_sample s
          JOIN hc_record r ON r.id = s.record_pk AND r.user_id = s.user_id
          WHERE s.user_id = ?
            AND r.record_type = 'HEART_RATE'
        )
        INSERT INTO health_daily_rollup (
          user_id, metric, local_date, value_sum, value_min, value_max, value_count, updated_at
        )
        SELECT
          ?,
          'HR',
          sample_date,
          SUM(bpm),
          MIN(bpm),
          MAX(bpm),
          COUNT(*)::int4,
          ?
        FROM sample_days
        WHERE sample_date = ANY(?)
        GROUP BY sample_date
        """;

    jdbcTemplate.update(
        con -> {
          PreparedStatement ps = con.prepareStatement(sql);
          ps.setObject(1, userId);
          ps.setObject(2, userId);
          ps.setTimestamp(3, updatedTs);
          ps.setArray(4, con.createArrayOf("date", sqlDates));
          return ps;
        });
  }

  private void deleteRollups(UUID userId, List<HealthMetric> metrics, List<LocalDate> dates) {
    String[] metricNames = metrics.stream().map(HealthMetric::name).toArray(String[]::new);
    Date[] sqlDates = toSqlDates(dates);
    jdbcTemplate.update(
        con -> {
          PreparedStatement ps =
              con.prepareStatement(
                  """
                  DELETE FROM health_daily_rollup
                  WHERE user_id = ?
                    AND metric = ANY(?)
                    AND local_date = ANY(?)
                  """);
          ps.setObject(1, userId);
          ps.setArray(2, con.createArrayOf("varchar", metricNames));
          ps.setArray(3, con.createArrayOf("date", sqlDates));
          return ps;
        });
  }

  private static Date[] toSqlDates(List<LocalDate> dates) {
    Date[] arr = new Date[dates.size()];
    for (int i = 0; i < dates.size(); i++) {
      arr[i] = Date.valueOf(dates.get(i));
    }
    return arr;
  }
}
