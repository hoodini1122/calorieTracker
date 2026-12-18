package com.nutritrack.health.service;

import com.nutritrack.health.config.HealthProperties;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class RetentionJob {

  private static final Logger log = LoggerFactory.getLogger(RetentionJob.class);
  private static final long RETENTION_LOCK_ID = 0x4E54_4843_5245_5401L;
  private static final int CHUNK_SIZE = 10_000;

  private final JdbcTemplate jdbcTemplate;
  private final TransactionTemplate transactionTemplate;
  private final HealthProperties healthProperties;
  private final Clock clock;

  public RetentionJob(
      JdbcTemplate jdbcTemplate,
      TransactionTemplate transactionTemplate,
      HealthProperties healthProperties,
      Clock clock) {
    this.jdbcTemplate = jdbcTemplate;
    this.transactionTemplate = transactionTemplate;
    this.healthProperties = healthProperties;
    this.clock = clock;
  }

  @Scheduled(cron = "${nutritrack.health.retention.cron}")
  public void runScheduled() {
    purgeExpiredHeartRateData();
  }

  public PurgeResult purgeExpiredHeartRateData() {
    Instant cutoff = clock.instant().minus(healthProperties.retention().heartRateSamples());
    return jdbcTemplate.execute(
        (ConnectionCallback<PurgeResult>)
            con -> {
              if (!tryAcquireLock(con)) {
                log.info("Skipping heart-rate retention purge; advisory lock held by another node");
                return new PurgeResult(false, 0, 0);
              }
              try {
                long samplesDeleted = deleteSamplesBefore(cutoff);
                long envelopesDeleted = deleteEnvelopesBefore(cutoff);
                log.info(
                    "Heart-rate retention purge completed: samplesDeleted={}, envelopesDeleted={}",
                    samplesDeleted,
                    envelopesDeleted);
                return new PurgeResult(true, samplesDeleted, envelopesDeleted);
              } finally {
                releaseLock(con);
              }
            });
  }

  private boolean tryAcquireLock(Connection con) throws java.sql.SQLException {
    try (PreparedStatement ps = con.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      try (ResultSet rs = ps.executeQuery()) {
        return rs.next() && rs.getBoolean(1);
      }
    }
  }

  private void releaseLock(Connection con) {
    try (PreparedStatement ps = con.prepareStatement("SELECT pg_advisory_unlock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      ps.execute();
    } catch (Exception ex) {
      log.warn("Failed to release retention advisory lock", ex);
    }
  }

  private long deleteSamplesBefore(Instant cutoff) {
    Timestamp cutoffTs = Timestamp.from(cutoff);
    long total = 0;
    int deleted;
    do {
      Integer chunk =
          transactionTemplate.execute(
              status ->
                  jdbcTemplate.update(
                      """
                      DELETE FROM hc_heart_rate_sample
                      WHERE (user_id, sample_time, record_pk) IN (
                        SELECT user_id, sample_time, record_pk
                        FROM hc_heart_rate_sample
                        WHERE sample_time < ?
                        LIMIT ?
                      )
                      """,
                      cutoffTs,
                      CHUNK_SIZE));
      deleted = chunk == null ? 0 : chunk;
      total += deleted;
    } while (deleted == CHUNK_SIZE);
    return total;
  }

  private long deleteEnvelopesBefore(Instant cutoff) {
    Timestamp cutoffTs = Timestamp.from(cutoff);
    long total = 0;
    int deleted;
    do {
      Integer chunk =
          transactionTemplate.execute(
              status ->
                  jdbcTemplate.update(
                      """
                      DELETE FROM hc_record
                      WHERE id IN (
                        SELECT id
                        FROM hc_record
                        WHERE record_type = 'HEART_RATE'
                          AND end_time < ?
                        LIMIT ?
                      )
                      """,
                      cutoffTs,
                      CHUNK_SIZE));
      deleted = chunk == null ? 0 : chunk;
      total += deleted;
    } while (deleted == CHUNK_SIZE);
    return total;
  }

  public record PurgeResult(boolean lockAcquired, long samplesDeleted, long envelopesDeleted) {}
}
