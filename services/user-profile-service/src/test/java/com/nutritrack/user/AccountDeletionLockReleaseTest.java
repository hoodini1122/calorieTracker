package com.nutritrack.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doCallRealMethod;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.jayway.jsonpath.JsonPath;
import com.nutritrack.user.service.AccountDeletionLock;
import com.nutritrack.user.service.AccountDeletionWorker;
import com.nutritrack.user.service.AccountDeletionWorker.Outcome;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * What happens when the worker's session lock cannot be released cleanly. The assertion that matters is that the next
 * run acquires the lock and finishes the job. The second assertion is that the failing physical session no longer
 * exists on the server, so the broken connection never went back to the pool still holding the lock.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.user.internal-api-key=test-internal-key-0123456789"
    })
@ExtendWith(OutputCaptureExtension.class)
class AccountDeletionLockReleaseTest {

  private static final String KEY = "test-internal-key-0123456789";

  @DynamicPropertySource
  static void downstreamUrls(DynamicPropertyRegistry registry) {
    registry.add("nutritrack.user.account-deletion.auth-url", Downstreams.AUTH::url);
    registry.add("nutritrack.user.account-deletion.diary-url", Downstreams.DIARY::url);
    registry.add("nutritrack.user.account-deletion.food-url", Downstreams.FOOD::url);
    registry.add("nutritrack.user.account-deletion.health-url", Downstreams.HEALTH::url);
    registry.add("nutritrack.user.account-deletion.training-url", Downstreams.TRAINING::url);
  }

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbc;
  @Autowired private AccountDeletionWorker worker;

  @MockitoSpyBean private AccountDeletionLock lock;

  @BeforeEach
  void clean() {
    Downstreams.resetAll();
    for (String sql :
        List.of(
            "delete from update_message_ack",
            "delete from user_feedback",
            "delete from user_goal",
            "delete from body_weight_log",
            "delete from account_deletion",
            "delete from app_user")) {
      jdbc.sql(sql).update();
    }
  }

  private UUID signIn(String sub) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/users/internal/upsert")
                    .header("X-Internal-Api-Key", KEY)
                    .contentType("application/json")
                    .content("{\"googleSub\":\"" + sub + "\",\"email\":\"" + sub + "@example.test\"}"))
            .andReturn()
            .getResponse()
            .getContentAsString();
    return UUID.fromString(JsonPath.read(body, "$.id"));
  }

  private void requestDeletion(UUID user) throws Exception {
    RequestPostProcessor as =
        SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(user.toString()));
    mockMvc.perform(
        delete("/api/users/me").with(as).contentType("application/json").content("{\"confirm\":\"DELETE\"}"));
  }

  private Instant timestamp(String column, UUID user) {
    List<Timestamp> rows =
        jdbc.sql("select " + column + " from account_deletion where user_id = :u")
            .param("u", user)
            .query(Timestamp.class)
            .list();
    return rows.isEmpty() || rows.get(0) == null ? null : rows.get(0).toInstant();
  }

  private static long backendPid(Connection connection) throws SQLException {
    try (Statement statement = connection.createStatement();
        ResultSet rs = statement.executeQuery("select pg_backend_pid()")) {
      rs.next();
      return rs.getLong(1);
    }
  }

  /** Polls until the server has ended the session. The abort is synchronous on our side, the server may lag. */
  private boolean sessionGone(long pid) throws InterruptedException {
    for (int i = 0; i < 100; i++) {
      long alive =
          jdbc.sql("select count(*) from pg_stat_activity where pid = :pid")
              .param("pid", pid)
              .query(Long.class)
              .single();
      if (alive == 0) {
        return true;
      }
      Thread.sleep(100);
    }
    return false;
  }

  /** Sets up one job that has finished its data steps and is waiting for its sweep. Returns the user. */
  private UUID pendingJob() throws Exception {
    UUID user = signIn("sub-release-" + UUID.randomUUID());
    requestDeletion(user);
    return user;
  }

  @Test
  void aThrowingUnlockAbortsTheSessionAndTheNextRunAcquiresTheLock(CapturedOutput output) throws Exception {
    UUID user = pendingJob();
    Instant requested = timestamp("requested_at", user);
    Instant sweep = timestamp("sweep_after", user);
    AtomicReference<Long> failedPid = new AtomicReference<>();

    doAnswer(
            invocation -> {
              failedPid.set(backendPid(invocation.getArgument(0)));
              throw new SQLException("simulated unlock failure");
            })
        .doCallRealMethod()
        .when(lock)
        .release(any());

    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);

    assertThat(output.getAll()).contains("failed to release account deletion lock key");
    assertThat(sessionGone(failedPid.get()))
        .as("the failing session was aborted, not returned to the pool")
        .isTrue();

    assertThat(worker.runOnce(sweep.plusSeconds(1))).as("the next run acquires the lock").isEqualTo(Outcome.RAN);
    assertThat(timestamp("completed_at", user)).as("and finishes the job").isNotNull();
  }

  @Test
  void anUnlockThatReturnsFalseAbortsTheSessionAndTheNextRunWorks(CapturedOutput output) throws Exception {
    UUID user = pendingJob();
    Instant requested = timestamp("requested_at", user);
    Instant sweep = timestamp("sweep_after", user);
    AtomicReference<Long> failedPid = new AtomicReference<>();

    doAnswer(
            invocation -> {
              failedPid.set(backendPid(invocation.getArgument(0)));
              return false;
            })
        .doCallRealMethod()
        .when(lock)
        .release(any());

    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);

    assertThat(output.getAll())
        .contains("was not held by this session")
        .contains(String.valueOf(AccountDeletionLock.KEY));
    assertThat(sessionGone(failedPid.get())).isTrue();

    assertThat(worker.runOnce(sweep.plusSeconds(1))).isEqualTo(Outcome.RAN);
    assertThat(timestamp("completed_at", user)).isNotNull();
  }

  /**
   * The abort itself fails. The session must still end: the physical backend is gone from the server, and the pool
   * does not hand that session to the next run, which acquires the lock and completes the job.
   */
  @Test
  void aFailedAbortEndsThePhysicalSessionAndThePoolNeverHandsItOut(CapturedOutput output) throws Exception {
    UUID user = pendingJob();
    Instant requested = timestamp("requested_at", user);
    Instant sweep = timestamp("sweep_after", user);
    AtomicReference<Long> failedPid = new AtomicReference<>();
    AtomicReference<Long> nextPid = new AtomicReference<>();

    // Force the non-clean path: the unlock fails, so the session must be discarded.
    doAnswer(
            invocation -> {
              failedPid.set(backendPid(invocation.getArgument(0)));
              throw new SQLException("simulated unlock failure");
            })
        .doCallRealMethod()
        .when(lock)
        .release(any());
    // And the pool's abort fails on that session.
    doAnswer(invocation -> { throw new SQLException("simulated abort failure"); })
        .when(lock)
        .abortSession(any());

    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);

    assertThat(output.getAll()).contains("account deletion session abort failed");
    assertThat(sessionGone(failedPid.get())).as("(a) the physical backend is gone").isTrue();

    // Record the backend of the next run's session, to prove the pool did not hand the discarded one back.
    doAnswer(
            invocation -> {
              boolean acquired = (Boolean) invocation.callRealMethod();
              if (acquired) {
                nextPid.set(backendPid(invocation.getArgument(0)));
              }
              return acquired;
            })
        .when(lock)
        .tryAcquire(any());

    assertThat(worker.runOnce(sweep.plusSeconds(1))).as("(c) the next run acquires the lock").isEqualTo(Outcome.RAN);
    assertThat(nextPid.get()).as("(b) the pool did not hand back the discarded session").isNotEqualTo(failedPid.get());
    assertThat(timestamp("completed_at", user)).as("(c) and completes the job").isNotNull();
  }

  @Test
  void aSessionKilledWhileHoldingTheLockReleasesItAndTheNextRunWorks() throws Exception {
    UUID user = pendingJob();
    Instant requested = timestamp("requested_at", user);
    Instant sweep = timestamp("sweep_after", user);
    AtomicReference<Long> killedPid = new AtomicReference<>();

    doAnswer(
            invocation -> {
              boolean acquired = (Boolean) invocation.callRealMethod();
              // Kill the holder's session right after it acquired the lock, from another session.
              killedPid.set(backendPid(invocation.getArgument(0)));
              jdbc.sql("select pg_terminate_backend(cast(:pid as integer))")
                  .param("pid", killedPid.get())
                  .query(Boolean.class)
                  .single();
              return acquired;
            })
        .when(lock)
        .tryAcquire(any());

    // The run finishes its work on other connections; its unlock then fails on the dead session.
    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);
    assertThat(sessionGone(killedPid.get())).isTrue();

    doCallRealMethod().when(lock).tryAcquire(any());
    assertThat(worker.runOnce(sweep.plusSeconds(1)))
        .as("the server released the killed session's lock")
        .isEqualTo(Outcome.RAN);
    assertThat(timestamp("completed_at", user)).isNotNull();
  }
}
