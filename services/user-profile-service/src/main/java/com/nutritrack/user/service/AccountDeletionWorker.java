package com.nutritrack.user.service;

import com.nutritrack.user.config.AccountDeletionProperties;
import com.nutritrack.user.config.UserProperties;
import com.nutritrack.user.domain.AccountDeletion;
import com.nutritrack.user.domain.AccountDeletionRepository;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Finishes deletion jobs. One worker at a time: a Postgres session advisory lock is held on its own connection for the
 * whole run, so a crash releases it. Each step is saved as soon as it succeeds, so a resumed run never repeats a finished
 * step. Failures are recorded with a step name and a sanitised reason only, and retried with backoff.
 *
 * <p>Order: the data steps (auth, diary, health, food) run first. The final sweep runs all four again once the access
 * token TTL has passed, then the account's rows are deleted in one transaction, the profile last.
 */
@Component
public class AccountDeletionWorker {

  private static final Logger log = LoggerFactory.getLogger(AccountDeletionWorker.class);
  private static final List<InternalDeleteClient.Step> DATA_STEPS =
      List.of(
          InternalDeleteClient.Step.AUTH,
          InternalDeleteClient.Step.DIARY,
          InternalDeleteClient.Step.HEALTH,
          InternalDeleteClient.Step.FOOD);

  public enum Outcome {
    RAN,
    SKIPPED_LOCKED
  }

  private final DataSource dataSource;
  private final AccountDeletionLock lock;
  private final AccountDeletionRepository jobs;
  private final InternalDeleteClient client;
  private final AccountDeletionProperties properties;
  private final String internalApiKey;
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;

  public AccountDeletionWorker(
      DataSource dataSource,
      AccountDeletionLock lock,
      AccountDeletionRepository jobs,
      InternalDeleteClient client,
      AccountDeletionProperties properties,
      UserProperties userProperties,
      JdbcClient jdbc,
      TransactionTemplate tx) {
    this.dataSource = dataSource;
    this.lock = lock;
    this.jobs = jobs;
    this.client = client;
    this.properties = properties;
    this.internalApiKey = userProperties.internalApiKey();
    this.jdbc = jdbc;
    this.tx = tx;
  }

  @Scheduled(
      initialDelayString = "${nutritrack.user.account-deletion.initial-delay:PT1M}",
      fixedDelayString = "${nutritrack.user.account-deletion.tick-interval:PT1M}")
  public void tick() {
    if (!properties.enabled()) {
      return;
    }
    try {
      runOnce(Instant.now());
    } catch (RuntimeException ex) {
      log.error("account deletion worker run failed: {}", ex.getClass().getSimpleName());
    }
  }

  /** One pass over the due jobs. Callable directly, so tests drive time explicitly. */
  public Outcome runOnce(Instant now) {
    Connection session = openSession();
    // A session is returned to the pool only when its lock was released and confirmed. Anything else is aborted, so
    // the server ends the session and drops the lock, and the pool never hands out a connection still holding it.
    boolean clean = false;
    try {
      if (!lock.tryAcquire(session)) {
        clean = true; // this session never acquired the lock, so there is nothing to release
        return Outcome.SKIPPED_LOCKED;
      }
      try {
        for (AccountDeletion due : jobs.findDue(now)) {
          process(due.getUserId(), now);
        }
      } finally {
        clean = releaseLock(session);
      }
      return Outcome.RAN;
    } catch (SQLException ex) {
      throw new IllegalStateException("account deletion lock unavailable", ex);
    } finally {
      closeSession(session, clean);
    }
  }

  private Connection openSession() {
    try {
      return dataSource.getConnection();
    } catch (SQLException ex) {
      throw new IllegalStateException("account deletion lock unavailable", ex);
    }
  }

  /** True only when the unlock was confirmed. A false result or an exception logs at WARN and returns false. */
  private boolean releaseLock(Connection session) {
    try {
      if (lock.release(session)) {
        return true;
      }
      log.warn(
          "account deletion lock key {} was not held by this session; aborting its connection",
          AccountDeletionLock.KEY);
      return false;
    } catch (SQLException ex) {
      log.warn(
          "failed to release account deletion lock key {} ({}); aborting its connection",
          AccountDeletionLock.KEY,
          ex.getClass().getSimpleName());
      return false;
    }
  }

  /** A confirmed-clean session goes back to the pool. Any other session is discarded, never returned alive. */
  private void closeSession(Connection session, boolean clean) {
    if (!clean) {
      lock.discard(session);
      return;
    }
    try {
      session.close();
    } catch (SQLException ex) {
      log.warn("account deletion session close failed ({})", ex.getClass().getSimpleName());
    }
  }

  private void process(java.util.UUID userId, Instant now) {
    AccountDeletion job = jobs.findById(userId).orElse(null);
    if (job == null || job.getCompletedAt() != null) {
      return;
    }
    if (now.isAfter(job.getRequestedAt().plus(properties.pendingAlertAfter()))) {
      // No user identifier in the log: the job is the record, and the owner's rule is no ids in logs.
      log.error("account deletion has been pending for more than {}", properties.pendingAlertAfter());
    }
    if (internalApiKey == null || internalApiKey.isBlank()) {
      fail(job, now, "INTERNAL_API_KEY is not set");
      return;
    }

    for (InternalDeleteClient.Step step : DATA_STEPS) {
      if (done(job, step)) {
        continue;
      }
      try {
        client.run(step, userId, internalApiKey);
        markDone(job, step, now);
      } catch (InternalDeleteClient.StepFailedException ex) {
        fail(job, now, ex.step() + ": " + ex.getMessage());
        return;
      }
    }

    if (now.isBefore(job.getSweepAfter())) {
      job.setNextAttemptAt(job.getSweepAfter());
      job.clearError();
      jobs.save(job);
      return;
    }
    sweep(job, userId, now);
  }

  private void sweep(AccountDeletion job, java.util.UUID userId, Instant now) {
    for (InternalDeleteClient.Step step : DATA_STEPS) {
      try {
        client.run(step, userId, internalApiKey);
      } catch (InternalDeleteClient.StepFailedException ex) {
        fail(job, now, "sweep " + ex.step() + ": " + ex.getMessage());
        return;
      }
    }
    tx.executeWithoutResult(
        status -> {
          jdbc.sql("delete from update_message_ack where user_id = :u").param("u", userId).update();
          jdbc.sql("delete from user_feedback where user_id = :u").param("u", userId).update();
          jdbc.sql("delete from user_goal where user_id = :u").param("u", userId).update();
          jdbc.sql("delete from body_weight_log where user_id = :u").param("u", userId).update();
          jdbc.sql("delete from app_user where id = :u").param("u", userId).update();
          job.setCompletedAt(now);
          job.clearError();
          jobs.save(job);
        });
  }

  private boolean done(AccountDeletion job, InternalDeleteClient.Step step) {
    return switch (step) {
      case AUTH -> job.getAuthDoneAt() != null;
      case DIARY -> job.getDiaryDoneAt() != null;
      case HEALTH -> job.getHealthDoneAt() != null;
      case FOOD -> job.getFoodDoneAt() != null;
    };
  }

  private void markDone(AccountDeletion job, InternalDeleteClient.Step step, Instant now) {
    switch (step) {
      case AUTH -> job.setAuthDoneAt(now);
      case DIARY -> job.setDiaryDoneAt(now);
      case HEALTH -> job.setHealthDoneAt(now);
      case FOOD -> job.setFoodDoneAt(now);
    }
    job.clearError();
    jobs.save(job);
  }

  private void fail(AccountDeletion job, Instant now, String error) {
    job.recordFailure(error, now.plus(backoff(job.getAttempts() + 1)));
    jobs.save(job);
    log.warn("account deletion step failed, attempt {}: {}", job.getAttempts(), error);
  }

  /** 1, 2, 4 … times the initial delay, capped at the maximum. */
  Duration backoff(int attempt) {
    int exponent = Math.min(Math.max(attempt - 1, 0), 30);
    Duration grown = properties.initialBackoff().multipliedBy(1L << exponent);
    return grown.compareTo(properties.maxBackoff()) > 0 ? properties.maxBackoff() : grown;
  }
}
