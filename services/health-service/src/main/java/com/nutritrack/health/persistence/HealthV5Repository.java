package com.nutritrack.health.persistence;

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
public class HealthV5Repository {

  private final JdbcClient jdbcClient;
  private final JdbcTemplate jdbcTemplate;

  public HealthV5Repository(JdbcClient jdbcClient, JdbcTemplate jdbcTemplate) {
    this.jdbcClient = jdbcClient;
    this.jdbcTemplate = jdbcTemplate;
  }

  public List<SleepSessionEntity> findSleepSessionsByLocalDateRange(
      UUID userId, LocalDate from, LocalDate to) {
    return jdbcClient
        .sql(
            """
            SELECT id, start_time, end_time, local_date, start_offset_sec, end_offset_sec, data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = 'SLEEP_SESSION'
              AND local_date >= :from
              AND local_date <= :to
            ORDER BY local_date ASC, start_time ASC, id ASC
            """)
        .param("userId", userId)
        .param("from", Date.valueOf(from))
        .param("to", Date.valueOf(to))
        .query(
            (rs, rowNum) ->
                new SleepSessionEntity(
                    rs.getLong("id"),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getDate("local_date").toLocalDate(),
                    rs.getObject("start_offset_sec", Integer.class),
                    rs.getObject("end_offset_sec", Integer.class),
                    rs.getString("data_origin")))
        .list();
  }

  public List<SleepStageEntity> findSleepStagesByRecordIds(List<Long> recordIds) {
    if (recordIds.isEmpty()) {
      return List.of();
    }
    Long[] ids = recordIds.toArray(Long[]::new);
    return jdbcTemplate.query(
        con -> {
          PreparedStatement ps =
              con.prepareStatement(
                  """
                  SELECT record_pk, start_time, end_time, stage
                  FROM hc_sleep_stage
                  WHERE record_pk = ANY(?)
                  ORDER BY record_pk ASC, start_time ASC, end_time ASC
                  """);
          ps.setArray(1, con.createArrayOf("bigint", ids));
          return ps;
        },
        (rs, rowNum) ->
            new SleepStageEntity(
                rs.getLong("record_pk"),
                rs.getTimestamp("start_time").toInstant(),
                rs.getTimestamp("end_time").toInstant(),
                rs.getShort("stage")));
  }

  public List<TimedValue> findHeartRateSamplesInclusive(UUID userId, Instant from, Instant to) {
    return jdbcClient
        .sql(
            """
            SELECT sample_time, bpm
            FROM hc_heart_rate_sample
            WHERE user_id = :userId
              AND sample_time >= :from
              AND sample_time <= :to
            ORDER BY sample_time ASC, record_pk ASC
            """)
        .param("userId", userId)
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new TimedValue(
                    rs.getTimestamp("sample_time").toInstant(),
                    BigDecimal.valueOf(rs.getShort("bpm"))))
        .list();
  }

  public List<TimedValue> findHeartRateSamplesHalfOpen(UUID userId, Instant from, Instant to) {
    return jdbcClient
        .sql(
            """
            SELECT sample_time, bpm
            FROM hc_heart_rate_sample
            WHERE user_id = :userId
              AND sample_time >= :from
              AND sample_time < :to
            ORDER BY sample_time ASC, record_pk ASC
            """)
        .param("userId", userId)
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new TimedValue(
                    rs.getTimestamp("sample_time").toInstant(),
                    BigDecimal.valueOf(rs.getShort("bpm"))))
        .list();
  }

  public Optional<LatestScalar> findLatestHeartRateSampleBefore(UUID userId, Instant beforeExclusive) {
    return jdbcClient
        .sql(
            """
            SELECT sample_time, bpm
            FROM hc_heart_rate_sample
            WHERE user_id = :userId
              AND sample_time < :before
            ORDER BY sample_time DESC, record_pk DESC
            LIMIT 1
            """)
        .param("userId", userId)
        .param("before", Timestamp.from(beforeExclusive))
        .query(
            (rs, rowNum) ->
                new LatestScalar(
                    rs.getTimestamp("sample_time").toInstant(),
                    BigDecimal.valueOf(rs.getShort("bpm")),
                    null))
        .optional();
  }

  public List<TimedValue> findScalarRecordsInRange(
      UUID userId, HealthRecordType type, Instant from, Instant to, boolean inclusiveEnd) {
    String comparator = inclusiveEnd ? "<=" : "<";
    return jdbcClient
        .sql(
            """
            SELECT start_time, value_a
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = :type
              AND value_a IS NOT NULL
              AND start_time >= :from
              AND start_time %s :to
            ORDER BY start_time ASC, id ASC
            """
                .formatted(comparator))
        .param("userId", userId)
        .param("type", type.name())
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new TimedValue(
                    rs.getTimestamp("start_time").toInstant(), rs.getBigDecimal("value_a")))
        .list();
  }

  public Optional<LatestScalar> findLatestScalarRecordBefore(
      UUID userId, HealthRecordType type, Instant beforeExclusive) {
    return jdbcClient
        .sql(
            """
            SELECT start_time, value_a, data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = :type
              AND value_a IS NOT NULL
              AND start_time < :before
            ORDER BY start_time DESC, id DESC
            LIMIT 1
            """)
        .param("userId", userId)
        .param("type", type.name())
        .param("before", Timestamp.from(beforeExclusive))
        .query(
            (rs, rowNum) ->
                new LatestScalar(
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getBigDecimal("value_a"),
                    rs.getString("data_origin")))
        .optional();
  }

  public List<MovementEntity> findMovementRecordsOverlapping(
      UUID userId, Instant from, Instant to) {
    return jdbcClient
        .sql(
            """
            SELECT start_time, end_time, value_a
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = 'MOVEMENT'
              AND value_a IS NOT NULL
              AND start_time < :to
              AND end_time > :from
            ORDER BY start_time ASC, id ASC
            """)
        .param("userId", userId)
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new MovementEntity(
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getBigDecimal("value_a")))
        .list();
  }

  public List<ExerciseIntervalEntity> findExerciseSessionsOverlapping(
      UUID userId, Instant from, Instant to) {
    return jdbcClient
        .sql(
            """
            SELECT id, start_time, end_time, subtype, title, data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = 'EXERCISE_SESSION'
              AND start_time < :to
              AND end_time > :from
            ORDER BY start_time ASC, id ASC
            """)
        .param("userId", userId)
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new ExerciseIntervalEntity(
                    rs.getLong("id"),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getObject("subtype", Short.class),
                    rs.getString("title"),
                    rs.getString("data_origin")))
        .list();
  }

  public List<ActiveCalorieEntity> findActiveCaloriesOverlapping(
      UUID userId, Instant from, Instant to) {
    return jdbcClient
        .sql(
            """
            SELECT start_time, end_time, value_a, data_origin
            FROM hc_record
            WHERE user_id = :userId
              AND record_type = 'ACTIVE_CALORIES'
              AND value_a IS NOT NULL
              AND (
                (start_time < :to AND end_time > :from)
                OR (start_time = end_time AND start_time >= :from AND start_time < :to)
              )
            ORDER BY data_origin ASC, start_time ASC, id ASC
            """)
        .param("userId", userId)
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query(
            (rs, rowNum) ->
                new ActiveCalorieEntity(
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getBigDecimal("value_a"),
                    rs.getString("data_origin")))
        .list();
  }

  public record SleepSessionEntity(
      long id,
      Instant startTime,
      Instant endTime,
      LocalDate localDate,
      Integer startOffsetSec,
      Integer endOffsetSec,
      String dataOrigin) {}

  public record SleepStageEntity(long recordPk, Instant startTime, Instant endTime, short stage) {}

  public record TimedValue(Instant t, BigDecimal v) {}

  public record LatestScalar(Instant t, BigDecimal v, String dataOrigin) {}

  public record MovementEntity(Instant start, Instant end, BigDecimal v) {}

  public record ExerciseIntervalEntity(
      long id, Instant startTime, Instant endTime, Short subtype, String title, String dataOrigin) {}

  public record ActiveCalorieEntity(
      Instant startTime, Instant endTime, BigDecimal value, String dataOrigin) {}
}
