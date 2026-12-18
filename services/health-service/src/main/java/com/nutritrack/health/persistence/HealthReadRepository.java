package com.nutritrack.health.persistence;

import io.swagger.v3.oas.annotations.media.Schema;
import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class HealthReadRepository {

  private final JdbcClient jdbcClient;
  private final JdbcTemplate jdbcTemplate;

  public HealthReadRepository(JdbcClient jdbcClient, JdbcTemplate jdbcTemplate) {
    this.jdbcClient = jdbcClient;
    this.jdbcTemplate = jdbcTemplate;
  }

  public List<RollupRow> findRollups(
      UUID userId, List<HealthMetric> metrics, LocalDate from, LocalDate to) {
    if (metrics.isEmpty()) {
      return List.of();
    }
    String[] metricNames = metrics.stream().map(HealthMetric::name).toArray(String[]::new);
    return jdbcTemplate.query(
        con -> {
          PreparedStatement ps =
              con.prepareStatement(
                  """
                  SELECT metric, local_date, value_sum, value_min, value_max, value_count
                  FROM health_daily_rollup
                  WHERE user_id = ?
                    AND metric = ANY(?)
                    AND local_date >= ?
                    AND local_date <= ?
                  ORDER BY local_date ASC, metric ASC
                  """);
          ps.setObject(1, userId);
          ps.setArray(2, con.createArrayOf("varchar", metricNames));
          ps.setDate(3, Date.valueOf(from));
          ps.setDate(4, Date.valueOf(to));
          return ps;
        },
        (rs, rowNum) ->
            new RollupRow(
                HealthMetric.valueOf(rs.getString("metric")),
                rs.getDate("local_date").toLocalDate(),
                rs.getBigDecimal("value_sum"),
                rs.getBigDecimal("value_min"),
                rs.getBigDecimal("value_max"),
                rs.getInt("value_count")));
  }

  public List<SleepSessionRow> findSleepSessions(UUID userId, LocalDate from, LocalDate to) {
    return jdbcClient
        .sql(
            """
            SELECT
              r.id,
              r.hc_record_id,
              r.start_time,
              r.end_time,
              r.local_date,
              ROUND(EXTRACT(EPOCH FROM (r.end_time - r.start_time)) / 60.0, 2) AS duration_min,
              r.data_origin,
              r.title,
              COALESCE(SUM(CASE WHEN s.stage = 5 THEN EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0 ELSE 0 END), 0) AS deep_min,
              COALESCE(SUM(CASE WHEN s.stage = 6 THEN EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0 ELSE 0 END), 0) AS rem_min,
              COALESCE(SUM(CASE WHEN s.stage = 4 THEN EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0 ELSE 0 END), 0) AS light_min,
              COALESCE(SUM(CASE WHEN s.stage = 1 THEN EXTRACT(EPOCH FROM (s.end_time - s.start_time)) / 60.0 ELSE 0 END), 0) AS awake_min
            FROM hc_record r
            LEFT JOIN hc_sleep_stage s ON s.record_pk = r.id
            WHERE r.user_id = :userId
              AND r.record_type = 'SLEEP_SESSION'
              AND r.local_date >= :from
              AND r.local_date <= :to
            GROUP BY r.id
            ORDER BY r.start_time DESC
            """)
        .param("userId", userId)
        .param("from", Date.valueOf(from))
        .param("to", Date.valueOf(to))
        .query(
            (rs, rowNum) ->
                new SleepSessionRow(
                    rs.getLong("id"),
                    rs.getString("hc_record_id"),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getDate("local_date").toLocalDate(),
                    rs.getBigDecimal("duration_min"),
                    rs.getString("data_origin"),
                    rs.getString("title"),
                    rs.getBigDecimal("deep_min"),
                    rs.getBigDecimal("rem_min"),
                    rs.getBigDecimal("light_min"),
                    rs.getBigDecimal("awake_min")))
        .list();
  }

  public boolean sleepSessionOwnedByUser(UUID userId, long recordId) {
    Integer count =
        jdbcClient
            .sql(
                """
                SELECT COUNT(*)
                FROM hc_record
                WHERE id = :id
                  AND user_id = :userId
                  AND record_type = 'SLEEP_SESSION'
                """)
            .param("id", recordId)
            .param("userId", userId)
            .query(Integer.class)
            .single();
    return count != null && count > 0;
  }

  public List<SleepStageDetailRow> findSleepStages(long recordId) {
    return jdbcClient
        .sql(
            """
            SELECT start_time, end_time, stage
            FROM hc_sleep_stage
            WHERE record_pk = :recordId
            ORDER BY start_time ASC
            """)
        .param("recordId", recordId)
        .query(
            (rs, rowNum) ->
                new SleepStageDetailRow(
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getShort("stage")))
        .list();
  }

  /** Intraday heart-rate buckets for one day. Named parameters: bucket, startOfDay, startOfNextDay, userId. */
  public static final String HEART_RATE_INTRADAY_SQL =
      """
      SELECT
        date_bin(CAST(:bucket AS interval), sample_time, :startOfDay) AS bucket_time,
        MIN(bpm) AS min_bpm,
        ROUND(AVG(bpm)::numeric, 2) AS avg_bpm,
        MAX(bpm) AS max_bpm,
        COUNT(*) AS sample_count
      FROM hc_heart_rate_sample
      WHERE user_id = :userId
        AND sample_time >= :startOfDay
        AND sample_time < :startOfNextDay
      GROUP BY bucket_time
      ORDER BY bucket_time ASC
      """;

  public List<HeartRateBucketRow> findHeartRateIntraday(
      UUID userId, Instant startOfDay, Instant startOfNextDay, String bucketIso) {
    return jdbcClient
        .sql(HEART_RATE_INTRADAY_SQL)
        .param("bucket", bucketIso)
        .param("startOfDay", Timestamp.from(startOfDay))
        .param("startOfNextDay", Timestamp.from(startOfNextDay))
        .param("userId", userId)
        .query(
            (rs, rowNum) ->
                new HeartRateBucketRow(
                    rs.getTimestamp("bucket_time").toInstant(),
                    rs.getInt("min_bpm"),
                    rs.getBigDecimal("avg_bpm"),
                    rs.getInt("max_bpm"),
                    rs.getInt("sample_count")))
        .list();
  }

  public List<VitalReadingRow> findVitals(
      UUID userId, HealthRecordType type, LocalDate from, LocalDate to) {
    return jdbcClient
        .sql(
            """
            SELECT
              id,
              hc_record_id,
              record_type,
              start_time,
              end_time,
              local_date,
              value_a,
              value_b,
              subtype,
              location,
              data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = :type
              AND local_date >= :from
              AND local_date <= :to
            ORDER BY start_time ASC
            """)
        .param("userId", userId)
        .param("type", type.name())
        .param("from", Date.valueOf(from))
        .param("to", Date.valueOf(to))
        .query(
            (rs, rowNum) ->
                new VitalReadingRow(
                    rs.getLong("id"),
                    rs.getString("hc_record_id"),
                    HealthRecordType.valueOf(rs.getString("record_type")),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getDate("local_date").toLocalDate(),
                    rs.getBigDecimal("value_a"),
                    rs.getBigDecimal("value_b"),
                    rs.getObject("subtype", Short.class),
                    rs.getObject("location", Short.class),
                    rs.getString("data_origin")))
        .list();
  }

  public List<VitalReadingRow> findLatestLowFreqVitals(UUID userId) {
    return jdbcClient
        .sql(
            """
            SELECT DISTINCT ON (record_type)
              id,
              hc_record_id,
              record_type,
              start_time,
              end_time,
              local_date,
              value_a,
              value_b,
              subtype,
              location,
              data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type IN (
                'RESTING_HEART_RATE',
                'HRV_RMSSD',
                'OXYGEN_SATURATION',
                'RESPIRATORY_RATE',
                'BLOOD_PRESSURE',
                'BODY_TEMPERATURE'
              )
            ORDER BY record_type, start_time DESC, id DESC
            """)
        .param("userId", userId)
        .query(
            (rs, rowNum) ->
                new VitalReadingRow(
                    rs.getLong("id"),
                    rs.getString("hc_record_id"),
                    HealthRecordType.valueOf(rs.getString("record_type")),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getDate("local_date").toLocalDate(),
                    rs.getBigDecimal("value_a"),
                    rs.getBigDecimal("value_b"),
                    rs.getObject("subtype", Short.class),
                    rs.getObject("location", Short.class),
                    rs.getString("data_origin")))
        .list();
  }

  public Optional<LatestHeartRateSample> findLatestHeartRateSample(UUID userId) {
    return jdbcClient
        .sql(
            """
            SELECT sample_time, bpm
            FROM hc_heart_rate_sample
            WHERE user_id = :userId
            ORDER BY sample_time DESC
            LIMIT 1
            """)
        .param("userId", userId)
        .query(
            (rs, rowNum) ->
                new LatestHeartRateSample(
                    rs.getTimestamp("sample_time").toInstant(), rs.getShort("bpm")))
        .optional();
  }

  public List<ExerciseSessionRow> findExerciseSessions(UUID userId, LocalDate from, LocalDate to) {
    return jdbcClient
        .sql(
            """
            SELECT
              id,
              hc_record_id,
              start_time,
              end_time,
              local_date,
              ROUND(EXTRACT(EPOCH FROM (end_time - start_time)) / 60.0, 2) AS duration_min,
              subtype,
              title,
              data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = 'EXERCISE_SESSION'
              AND local_date >= :from
              AND local_date <= :to
            ORDER BY start_time DESC
            """)
        .param("userId", userId)
        .param("from", Date.valueOf(from))
        .param("to", Date.valueOf(to))
        .query(
            (rs, rowNum) ->
                new ExerciseSessionRow(
                    rs.getLong("id"),
                    rs.getString("hc_record_id"),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getDate("local_date").toLocalDate(),
                    rs.getBigDecimal("duration_min"),
                    rs.getObject("subtype", Short.class),
                    rs.getString("title"),
                    rs.getString("data_origin")))
        .list();
  }

  public record RollupRow(
      HealthMetric metric,
      LocalDate localDate,
      BigDecimal valueSum,
      BigDecimal valueMin,
      BigDecimal valueMax,
      int valueCount) {}

  public record SleepSessionRow(
      long id,
      String hcRecordId,
      Instant startTime,
      Instant endTime,
      LocalDate localDate,
      BigDecimal durationMinutes,
      String dataOrigin,
      String title,
      BigDecimal deepMinutes,
      BigDecimal remMinutes,
      BigDecimal lightMinutes,
      BigDecimal awakeMinutes) {}

  public record SleepStageDetailRow(
      Instant startTime,
      Instant endTime,
      @Schema(
              description =
                  "Sleep stage code. Counted in the stage totals: 1 awake, 4 light, 5 deep, 6 REM. "
                      + "Codes 2 (sleeping, unspecified) and 3 (out of bed) are stored but not counted in the stage totals.",
              allowableValues = {"0", "1", "2", "3", "4", "5", "6"},
              example = "5")
          short stage) {}

  public record HeartRateBucketRow(
      Instant t, int min, BigDecimal avg, int max, int count) {}

  public record VitalReadingRow(
      long id,
      String hcRecordId,
      HealthRecordType recordType,
      Instant startTime,
      Instant endTime,
      LocalDate localDate,
      BigDecimal value,
      BigDecimal value2,
      Short subtype,
      Short location,
      String dataOrigin) {}

  public record LatestHeartRateSample(Instant sampleTime, short bpm) {}

  public record ExerciseSessionRow(
      long id,
      String hcRecordId,
      Instant startTime,
      Instant endTime,
      LocalDate localDate,
      BigDecimal durationMinutes,
      Short subtype,
      String title,
      String dataOrigin) {}
}
