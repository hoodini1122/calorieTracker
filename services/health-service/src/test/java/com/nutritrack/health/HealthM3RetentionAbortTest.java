package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import com.nutritrack.health.config.HealthProperties;
import com.nutritrack.health.service.RetentionJob;
import com.zaxxer.hikari.HikariDataSource;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The unlock-failure path in {@link RetentionJob}: when {@code pg_advisory_unlock} fails the session
 * may still hold the lock, so the job aborts the connection. What is NOT proven by a proxy that
 * intercepts {@code abort} is what happens to the real pooled connection afterwards: is it evicted
 * instead of returned poisoned to the pool, does the purge still finish its deletes, and is a rerun
 * idempotent?
 */
@SpringBootTest
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "spring.datasource.hikari.minimum-idle=0",
      "spring.datasource.hikari.maximum-pool-size=2",
      "logging.level.com.zaxxer.hikari=DEBUG"
    })
class HealthM3RetentionAbortTest {

  private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-000000000903");
  private static final long RETENTION_LOCK_ID = 0x4E54_4843_5245_5401L;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private TransactionTemplate transactionTemplate;
  @Autowired private HealthProperties healthProperties;
  @Autowired private DataSource dataSource;

  @BeforeEach
  void cleanTables() {
    jdbcClient.sql("DELETE FROM hc_heart_rate_sample").update();
    jdbcClient.sql("DELETE FROM hc_sleep_stage").update();
    jdbcClient.sql("DELETE FROM hc_record").update();
    jdbcClient.sql("DELETE FROM health_daily_rollup").update();
    jdbcClient.sql("DELETE FROM hc_device_daily_total").update();
    jdbcClient.sql("DELETE FROM hc_sync_state").update();
  }

  @Test
  void unlockFailureAbortsTheRealPooledConnectionAndTheJobIsRerunnable() {
    HikariDataSource hikari = (HikariDataSource) dataSource;
    int totalBefore = hikari.getHikariPoolMXBean().getTotalConnections();
    int idleBefore = hikari.getHikariPoolMXBean().getIdleConnections();

    jdbcClient
        .sql(
            """
            INSERT INTO hc_heart_rate_sample (user_id, sample_time, record_pk, bpm)
            VALUES (:u, now() - interval '200 days', 9101, 70),
                   (:u, now() - interval '1 day', 9102, 72)
            """)
        .param("u", USER)
        .update();

    AtomicBoolean realAbortCalled = new AtomicBoolean(false);
    java.util.concurrent.atomic.AtomicInteger jobBackendPid =
        new java.util.concurrent.atomic.AtomicInteger();
    DataSource abortingDataSource = unlockFailsThenRealAbort(realAbortCalled, jobBackendPid);
    RetentionJob job =
        new RetentionJob(
            new JdbcTemplate(abortingDataSource),
            transactionTemplate,
            healthProperties,
            Clock.fixed(Instant.now(), ZoneOffset.UTC));

    java.util.concurrent.atomic.AtomicReference<RetentionJob.PurgeResult> resultRef =
        new java.util.concurrent.atomic.AtomicReference<>();
    Throwable thrown = catchThrowable(() -> resultRef.set(job.purgeExpiredHeartRateData()));
    System.out.println("OBSERVED purge outcome: " + thrown);
    System.out.println("OBSERVED job backend pid: " + jobBackendPid.get());
    assertThat(thrown)
        .as("the failed unlock is handled inside the job, so the purge still returns a result")
        .isNull();
    RetentionJob.PurgeResult purged = resultRef.get();
    assertThat(purged.lockAcquired()).isTrue();
    assertThat(purged.samplesDeleted()).isEqualTo(1);
    assertThat(purged.envelopesDeleted()).isZero();

    assertThat(realAbortCalled)
        .as("a failed unlock must abort the session so the advisory lock cannot leak")
        .isTrue();

    // The expired sample was deleted before the unlock failure; the fresh one stays.
    assertThat(countSamples()).isEqualTo(1);
    assertThat(sampleExists(9102)).isTrue();

    // The aborted server session is gone (that is what releases the lock).
    Integer sessionRows =
        jdbcClient
            .sql("SELECT COUNT(*) FROM pg_stat_activity WHERE pid = :pid")
            .param("pid", jobBackendPid.get())
            .query(Integer.class)
            .single();
    assertThat(sessionRows)
        .as("aborting the connection ended the server session (pid %s)", jobBackendPid.get())
        .isZero();

    // The advisory lock must be free again, and the pool must still serve after eviction.
    assertThat(tryAcquireRetentionLock()).as("lock released by the aborted session").isTrue();
    releaseRetentionLock();
    for (int i = 0; i < 5; i++) {
      assertThat(jdbcClient.sql("SELECT 1").query(Integer.class).single()).isEqualTo(1);
    }

    int totalAfter = hikari.getHikariPoolMXBean().getTotalConnections();
    System.out.println(
        "OBSERVED pool connections total before="
            + totalBefore
            + " idleBefore="
            + idleBefore
            + " totalAfter="
            + totalAfter
            + " activeAfter="
            + hikari.getHikariPoolMXBean().getActiveConnections());
    assertThat(hikari.getHikariPoolMXBean().getActiveConnections())
        .as("no connection is left checked out by the failed purge")
        .isZero();
    assertThat(totalAfter)
        .as("the aborted connection was evicted, not kept in the pool alongside a new one")
        .isLessThanOrEqualTo(1);

    // A rerun on the real pool finishes without double-deleting and without a stale lock.
    RetentionJob rerun =
        new RetentionJob(
            jdbcTemplate,
            transactionTemplate,
            healthProperties,
            Clock.fixed(Instant.now(), ZoneOffset.UTC));
    RetentionJob.PurgeResult result = rerun.purgeExpiredHeartRateData();
    assertThat(result.lockAcquired()).isTrue();
    assertThat(result.samplesDeleted()).isZero();
    assertThat(result.envelopesDeleted()).isZero();
    assertThat(countSamples()).isEqualTo(1);
  }

  private int countSamples() {
    Integer count =
        jdbcClient
            .sql("SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u")
            .param("u", USER)
            .query(Integer.class)
            .single();
    return count == null ? 0 : count;
  }

  private boolean sampleExists(int recordPk) {
    Integer count =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM hc_heart_rate_sample WHERE user_id = :u AND record_pk = :p")
            .param("u", USER)
            .param("p", recordPk)
            .query(Integer.class)
            .single();
    return count != null && count > 0;
  }

  private boolean tryAcquireRetentionLock() {
    try (Connection con = dataSource.getConnection();
        PreparedStatement ps = con.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      try (ResultSet rs = ps.executeQuery()) {
        return rs.next() && rs.getBoolean(1);
      }
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  private void releaseRetentionLock() {
    try (Connection con = dataSource.getConnection();
        PreparedStatement ps = con.prepareStatement("SELECT pg_advisory_unlock(?)")) {
      ps.setLong(1, RETENTION_LOCK_ID);
      ps.executeQuery().close();
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * Delegates to the real pool, but on the unlock statement it first runs the real unlock (so the
   * lock is genuinely released) and then throws, and on {@code abort} it aborts the real pooled
   * connection instead of just recording the call.
   */
  private DataSource unlockFailsThenRealAbort(
      AtomicBoolean aborted, java.util.concurrent.atomic.AtomicInteger backendPid) {
    return (DataSource)
        Proxy.newProxyInstance(
            getClass().getClassLoader(),
            new Class<?>[] {DataSource.class},
            (proxy, method, args) -> {
              if (!method.getName().startsWith("getConnection")) {
                return method.invoke(dataSource, args);
              }
              Connection real = (Connection) method.invoke(dataSource, args);
              return Proxy.newProxyInstance(
                  getClass().getClassLoader(),
                  new Class<?>[] {Connection.class},
                  (p, m, a) -> {
                    if (m.getName().equals("abort")) {
                      aborted.set(true);
                      real.abort((java.util.concurrent.Executor) a[0]);
                      return null;
                    }
                    Object value = m.invoke(real, a);
                    if (m.getName().equals("prepareStatement")
                        && ((String) a[0]).contains("pg_advisory_unlock")) {
                      try (Statement pidStatement = real.createStatement();
                          ResultSet pidResult = pidStatement.executeQuery("SELECT pg_backend_pid()")) {
                        pidResult.next();
                        backendPid.set(pidResult.getInt(1));
                      }
                      PreparedStatement realPs = (PreparedStatement) value;
                      try (ResultSet rs = realPs.executeQuery()) {
                        assertThat(rs.next() && rs.getBoolean(1))
                            .as("the real unlock ran before the simulated failure")
                            .isTrue();
                      }
                      realPs.close();
                      return Proxy.newProxyInstance(
                          getClass().getClassLoader(),
                          new Class<?>[] {PreparedStatement.class, Statement.class},
                          (p2, m2, a2) -> {
                            if (m2.getName().equals("executeQuery")) {
                              throw new SQLException("simulated advisory unlock failure");
                            }
                            if (m2.getName().equals("close")) {
                              return null;
                            }
                            throw new UnsupportedOperationException(m2.getName());
                          });
                    }
                    return value;
                  });
            });
  }
}
