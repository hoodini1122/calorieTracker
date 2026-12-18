package com.nutritrack.health.persistence;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class HeartRateSampleRepository {

  private final JdbcTemplate jdbcTemplate;

  public HeartRateSampleRepository(JdbcTemplate jdbcTemplate) {
    this.jdbcTemplate = jdbcTemplate;
  }

  public void deleteSamplesForEnvelopes(UUID userId, List<EnvelopeRange> envelopes) {
    if (envelopes.isEmpty()) {
      return;
    }
    jdbcTemplate.batchUpdate(
        """
        DELETE FROM hc_heart_rate_sample
        WHERE user_id = ?
          AND sample_time >= ?
          AND sample_time <= ?
          AND record_pk = ?
        """,
        envelopes,
        500,
        (ps, env) -> {
          ps.setObject(1, userId);
          ps.setTimestamp(2, Timestamp.from(env.startTime()));
          ps.setTimestamp(3, Timestamp.from(env.endTime()));
          ps.setLong(4, env.recordPk());
        });
  }

  public void insertSamples(UUID userId, List<SampleRow> samples) {
    if (samples.isEmpty()) {
      return;
    }
    jdbcTemplate.batchUpdate(
        """
        INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, sample_time, record_pk) DO UPDATE SET
          bpm = EXCLUDED.bpm
        """,
        samples,
        1000,
        (ps, row) -> {
          ps.setObject(1, userId);
          ps.setTimestamp(2, Timestamp.from(row.sampleTime()));
          ps.setLong(3, row.recordPk());
          ps.setShort(4, row.bpm());
        });
  }

  public record EnvelopeRange(long recordPk, Instant startTime, Instant endTime) {}

  public record SampleRow(Instant sampleTime, long recordPk, short bpm) {}
}
