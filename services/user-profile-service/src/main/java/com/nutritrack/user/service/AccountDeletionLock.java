package com.nutritrack.user.service;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The Postgres session advisory lock for the account-deletion worker. It is session-level, so it lives on the
 * connection that acquired it and is released by the server when that session ends.
 */
@Component
public class AccountDeletionLock {

  /** Arbitrary, fixed key for this service's advisory lock. */
  public static final long KEY = 7_412_889_001L;

  private static final Logger log = LoggerFactory.getLogger(AccountDeletionLock.class);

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
   * session's to release, so the caller must not treat the session as clean.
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
   * Ends the physical session. The server then releases any session lock it still holds, so a connection whose unlock
   * is in doubt is never returned to the pool with the lock.
   */
  public void abort(Connection session) {
    try {
      session.abort(Runnable::run);
    } catch (Exception ex) {
      log.error("Failed to abort account deletion lock session: {}", ex.getClass().getSimpleName());
    }
  }
}
