package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nutritrack.health.config.HealthProperties;
import com.nutritrack.health.service.RetentionJob;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Retention chunks are autocommitted on the lock-holding connection, so a failure part-way through
 * a purge leaves a partially purged dataset. A rerun must finish the remainder and a further rerun
 * must delete nothing, instead of compounding or aborting on the leftovers.
 */
@SpringBootTest
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3RetentionRerunTest {

  private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-000000000902");
  private static final long RETENTION_LOCK_ID = 0x4E54_4843_5245_5401L;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private TransactionTemplate transactionTemplate;
  @Autowired private HealthProperties healthProperties;
  @Autowired private DataSource dataSource;

  @BeforeEach
  void cleanTablesAndAnyLeftoverFailureTrigger() {
    dropFailureInjection();
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();
  }

  @AfterEach
  void removeFailureInjection() {
    dropFailureInjection();
  }

  @Test
  void purgeFailingAfterTheFirstChunkLeavesCommittedRowsAndRerunFinishesThemIdempotently() {
    Instant now = Instant.now();
    Instant expiredBase = now.minus(Duration.ofDays(120));
    Instant fresh = now.minus(Duration.ofDays(5));

    // 10_005 expired samples: one full chunk, then a remainder of 5.
    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            SELECT :u, CAST(:base AS timestamptz) + (g * interval '1 second'), 9001, 70
            FROM generate_series(1, 10005) AS g
            """)
        .param("u", USER)
        .param("base", Timestamp.from(expiredBase))
        .update();
    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            VALUES (:u, :fresh, 9002, 75)
            """)
        .param("u", USER)
        .param("fresh", Timestamp.from(fresh))
        .update();

    installFailureAfterRowsDeleted(10_000);

    RetentionJob job =
        new RetentionJob(
            jdbcTemplate, transactionTemplate, healthProperties, Clock.fixed(now, ZoneOffset.UTC));

    // The first chunk (10_000 rows) commits; the second statement fails.
    assertThatThrownBy(job::purgeExpiredHeartRateData).isInstanceOf(DataAccessException.class);

    assertThat(countSamples())
        .as("first chunk is committed, the failing chunk is rolled back, fresh row untouched")
        .isEqualTo(6);

    // The advisory lock must not leak from the failed run.
    assertThat(tryAcquireRetentionLock()).isTrue();

    // Drop the induced failure: the rerun finishes the remainder and does not double-delete.
    dropFailureInjection();

    RetentionJob.PurgeResult rerun = job.purgeExpiredHeartRateData();
    assertThat(rerun.lockAcquired()).isTrue();
    assertThat(rerun.samplesDeleted()).isEqualTo(5);
    assertThat(rerun.envelopesDeleted()).isZero();
    assertThat(countSamples()).isEqualTo(1);

    RetentionJob.PurgeResult thirdRun = job.purgeExpiredHeartRateData();
    assertThat(thirdRun.lockAcquired()).isTrue();
    assertThat(thirdRun.samplesDeleted()).isZero();
    assertThat(thirdRun.envelopesDeleted()).isZero();
    assertThat(countSamples()).isEqualTo(1);
  }

  @Test
  void concurrentRetentionIndexBuildFinishedValidAndCoversTheRetentionPredicate() {
    Boolean valid =
        jdbcClient
            .sql(
                """
                SELECT i.indisvalid FROM pg_index i
                JOIN pg_class c ON c.oid = i.indexrelid
                WHERE c.relname = 'idx_hc_record_hr_end_time'
                """)
            .query(Boolean.class)
            .single();
    // A CREATE INDEX CONCURRENTLY that fails leaves the index present but invalid, so existence is
    // not enough: outflow retention would silently fall back to a scan.
    assertThat(valid).as("idx_hc_record_hr_end_time must be valid").isTrue();

    String definition =
        jdbcClient
            .sql(
                "SELECT pg_get_indexdef(oid) FROM pg_class WHERE relname = 'idx_hc_record_hr_end_time'")
            .query(String.class)
            .single();
    assertThat(definition).contains("end_time").contains("HEART_RATE");
  }

  // --- helpers ---

  private int countSamples() {
    return jdbcClient
        .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
        .param("u", USER)
        .query(Integer.class)
        .single();
  }

  private void installFailureAfterRowsDeleted(int allowedRows) {
    jdbcTemplate.execute("CREATE TABLE m3_hr_delete_counter (n bigint NOT NULL)");
    jdbcTemplate.update("INSERT INTO m3_hr_delete_counter (n) VALUES (0)");
    jdbcTemplate.execute(
        """
        CREATE FUNCTION m3_fail_after_rows() RETURNS trigger AS $$
        DECLARE current_n bigint;
        BEGIN
          UPDATE m3_hr_delete_counter SET n = n + 1 RETURNING n INTO current_n;
          IF current_n > %d THEN
            RAISE EXCEPTION 'simulated mid-purge failure';
          END IF;
          RETURN OLD;
        END;
        $$ LANGUAGE plpgsql
        """
            .formatted(allowedRows));
    jdbcTemplate.execute(
        """
        CREATE TRIGGER m3_fail_after_rows
        BEFORE DELETE ON hc_heart_rate_sample
        FOR EACH ROW EXECUTE FUNCTION m3_fail_after_rows()
        """);
  }

  private void dropFailureInjection() {
    jdbcTemplate.execute(
        "DROP TRIGGER IF EXISTS m3_fail_after_rows ON hc_heart_rate_sample");
    jdbcTemplate.execute("DROP FUNCTION IF EXISTS m3_fail_after_rows()");
    jdbcTemplate.execute("DROP TABLE IF EXISTS m3_hr_delete_counter");
  }

  private boolean tryAcquireRetentionLock() {
    try (Connection con = dataSource.getConnection()) {
      try (PreparedStatement lock = con.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
        lock.setLong(1, RETENTION_LOCK_ID);
        try (ResultSet rs = lock.executeQuery()) {
          boolean acquired = rs.next() && rs.getBoolean(1);
          if (acquired) {
            try (PreparedStatement unlock = con.prepareStatement("SELECT pg_advisory_unlock(?)")) {
              unlock.setLong(1, RETENTION_LOCK_ID);
              unlock.execute();
            }
          }
          return acquired;
        }
      }
    } catch (Exception e) {
      throw new RuntimeException(e);
    }
  }
}
