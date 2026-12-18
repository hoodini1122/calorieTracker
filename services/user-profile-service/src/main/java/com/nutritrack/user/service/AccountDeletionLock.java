package com.nutritrack.user.service;

import com.zaxxer.hikari.HikariDataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The Postgres session advisory lock for the account-deletion worker. It is session-level, so it lives on the
 * connection that acquired it and is released by the server when that session ends.
 *
 * <p>Invariant: a session that may still hold the lock never goes back to the pool alive. {@link #discard} is the only
 * way such a session leaves the worker. It aborts the session through the pool; if that fails it ends the physical
 * session itself and evicts the pool entry, so the server drops the lock whatever the pool does next.
 */
@Component
public class AccountDeletionLock {

  /** Arbitrary, fixed key for this service's advisory lock. */
  public static final long KEY = 7_412_889_001L;

  private static final Logger log = LoggerFactory.getLogger(AccountDeletionLock.class);

  private final DataSource dataSource;

  public AccountDeletionLock(DataSource dataSource) {
    this.dataSource = dataSource;
  }

  /** True when this session now holds the lock. */
  public boolean tryAcquire(Connection session) throws SQLException {
    try (PreparedStatement statement = session.prepareStatement("select pg_try_advisory_lock(?)")) {
      statement.setLong(1, KEY);
      try (ResultSet rs = statement.executeQuery()) {
        return rs.next() && rs.getBoolean(1);
      }
    }
  }

  /**
   * True only when Postgres confirms this session held the lock and released it. False means the lock is not this
   * session's to release, so the caller must discard the session rather than return it.
   */
  public boolean release(Connection session) throws SQLException {
    try (PreparedStatement statement = session.prepareStatement("select pg_advisory_unlock(?)")) {
      statement.setLong(1, KEY);
      try (ResultSet rs = statement.executeQuery()) {
        return rs.next() && rs.getBoolean(1);
      }
    }
  }

  /**
   * Ends a session that may still hold the lock. On return, the physical session is gone (or the call threw, and the
   * caller's session is not reusable). Abort is the pool's own termination: the connection is closed and its slot freed.
   * If abort fails, the driver connection is closed directly and the pool entry evicted, so the entry can never be
   * handed out again. The final close() then returns an entry the pool has already evicted, which the pool destroys
   * rather than pools.
   */
  public void discard(Connection session) {
    try {
      abortSession(session);
      return;
    } catch (SQLException | RuntimeException ex) {
      log.warn("account deletion session abort failed ({}); ending the session directly", ex.getClass().getSimpleName());
    }
    try {
      session.unwrap(Connection.class).close();
    } catch (SQLException | RuntimeException ex) {
      throw new IllegalStateException("account deletion session could not be ended", ex);
    }
    if (dataSource instanceof HikariDataSource hikari) {
      hikari.evictConnection(session);
    }
    closeQuietly(session);
  }

  /** The pool's own termination. Exposed so the failure path can be exercised. */
  public void abortSession(Connection session) throws SQLException {
    session.abort(Runnable::run);
  }

  private static void closeQuietly(Connection session) {
    try {
      session.close();
    } catch (SQLException ex) {
      log.warn("account deletion session close after eviction failed ({})", ex.getClass().getSimpleName());
    }
  }
}
