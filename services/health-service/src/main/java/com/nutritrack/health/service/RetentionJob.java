package com.nutritrack.health.service;

import com.nutritrack.health.config.HealthProperties;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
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

  private static final String DELETE_SAMPLES_CHUNK =
      """
      DELETE FROM hc_heart_rate_sample
      WHERE (user_id, sample_time, record_pk) IN (
        SELECT user_id, sample_time, record_pk
        FROM hc_heart_rate_sample
        WHERE sample_time < ?
        LIMIT ?
      )
      """;

  private static final String DELETE_ENVELOPES_CHUNK =
      """
      DELETE FROM hc_record
      WHERE id IN (
        SELECT id
        FROM hc_record
        WHERE record_type = 'HEART_RATE'
          AND end_time < ?
        LIMIT ?
      )
      """;

  private final JdbcTemplate jdbcTemplate;
  // Kept for constructor compatibility; chunks now run on the lock-holding connection.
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

  /**
   * Runs the purge on one pooled connection: the session-level advisory lock and every chunk share
   * that connection. Each chunk is its own autocommit statement, so no chunk holds a long
   * transaction.
   */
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
                con.setAutoCommit(true);
                long samplesDeleted = deleteInChunks(con, DELETE_SAMPLES_CHUNK, cutoff);
                long envelopesDeleted = deleteInChunks(con, DELETE_ENVELOPES_CHUNK, cutoff);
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

  private boolean tryAcquireLock(Connection con) throws SQLException {
    try (PreparedStatement ps = con.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      try (ResultSet rs = ps.executeQuery()) {
        return rs.next() && rs.getBoolean(1);
      }
    }
  }

  /**
   * Unlocks the session lock. If the unlock fails the session may still hold the lock, so the
   * connection is aborted: the server session ends and releases it, and Hikari evicts the connection
   * when it is next used or returned.
   */
  private void releaseLock(Connection con) {
    try (PreparedStatement ps = con.prepareStatement("SELECT pg_advisory_unlock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      try (ResultSet rs = ps.executeQuery()) {
        if (rs.next() && rs.getBoolean(1)) {
          return;
        }
      }
      log.error("Retention advisory lock was not held by this session; aborting connection");
      abortQuietly(con);
    } catch (Exception ex) {
      log.error("Failed to release retention advisory lock; aborting connection", ex);
      abortQuietly(con);
    }
  }

  private static void abortQuietly(Connection con) {
    try {
      con.abort(Runnable::run);
    } catch (Exception abortEx) {
      log.error("Failed to abort connection after lock release failure", abortEx);
    }
  }

  private long deleteInChunks(Connection con, String chunkSql, Instant cutoff) throws SQLException {
    Timestamp cutoffTs = Timestamp.from(cutoff);
    long total = 0;
    int deleted;
    try (PreparedStatement ps = con.prepareStatement(chunkSql)) {
      do {
        ps.setTimestamp(1, cutoffTs);
        ps.setInt(2, CHUNK_SIZE);
        deleted = ps.executeUpdate();
        total += deleted;
      } while (deleted == CHUNK_SIZE);
    }
    return total;
  }

  public record PurgeResult(boolean lockAcquired, long samplesDeleted, long envelopesDeleted) {}
}
