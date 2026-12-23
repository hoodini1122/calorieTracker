package com.nutritrack.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.nutritrack.user.service.AccountDeletionWorker;
import com.nutritrack.user.service.AccountDeletionWorker.Outcome;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * Account deletion, user-profile side, on Postgres (advisory locks need it). Downstream services are counting stubs.
 * The worker is driven with explicit times, so nothing waits on the clock.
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
class AccountDeletionTest {

  static final String KEY = "test-internal-key-0123456789";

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

  @BeforeEach
  void clean() {
    Downstreams.resetAll();
    for (String sql :
        List.of(
            "delete from update_message_ack",
            "delete from update_message",
            "delete from user_feedback",
            "delete from user_goal",
            "delete from body_weight_log",
            "delete from account_deletion",
            "delete from app_user")) {
      jdbc.sql(sql).update();
    }
  }

  @AfterEach
  void resetStubs() {
    Downstreams.resetAll();
  }

  // ---- helpers ----

  private static RequestPostProcessor asUser(UUID user) {
    return SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(user.toString()));
  }

  private UUID signIn(String sub) throws Exception {
    String body =
        mockMvc
            .perform(
                post("/api/users/internal/upsert")
                    .header("X-Internal-Api-Key", KEY)
                    .contentType("application/json")
                    .content(
                        "{\"googleSub\":\""
                            + sub
                            + "\",\"email\":\""
                            + sub
                            + "@example.test\",\"displayName\":\""
                            + sub
                            + "\"}"))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return UUID.fromString(JsonPath.read(body, "$.id"));
  }

  private String requestDeletion(UUID user) throws Exception {
    return mockMvc
        .perform(
            delete("/api/users/me")
                .with(asUser(user))
                .contentType("application/json")
                .content("{\"confirm\":\"DELETE\"}"))
        .andExpect(status().isAccepted())
        .andReturn()
        .getResponse()
        .getContentAsString();
  }

  private Instant timestamp(String sql, UUID user) {
    List<Timestamp> rows = jdbc.sql(sql).param("u", user).query(Timestamp.class).list();
    return rows.isEmpty() || rows.get(0) == null ? null : rows.get(0).toInstant();
  }

  private Instant requestedAt(UUID user) {
    return timestamp("select requested_at from account_deletion where user_id = :u", user);
  }

  private Instant sweepAfter(UUID user) {
    return timestamp("select sweep_after from account_deletion where user_id = :u", user);
  }

  private Instant nextAttemptAt(UUID user) {
    return timestamp("select next_attempt_at from account_deletion where user_id = :u", user);
  }

  private Instant completedAt(UUID user) {
    return timestamp("select completed_at from account_deletion where user_id = :u", user);
  }

  private Instant stepDone(UUID user, String column) {
    return timestamp("select " + column + " from account_deletion where user_id = :u", user);
  }

  private Instant lockedAt(UUID user) {
    return timestamp("select deletion_requested_at from app_user where id = :u", user);
  }

  private String lastError(UUID user) {
    List<String> rows =
        jdbc.sql("select last_error from account_deletion where user_id = :u")
            .param("u", user)
            .query(String.class)
            .list();
    return rows.isEmpty() ? null : rows.get(0);
  }

  private int attempts(UUID user) {
    return jdbc.sql("select attempts from account_deletion where user_id = :u")
        .param("u", user)
        .query(Integer.class)
        .single();
  }

  private long count(String sql, UUID user) {
    return jdbc.sql(sql).param("u", user).query(Long.class).single();
  }

  private long appUserRows(UUID user) {
    return count("select count(*) from app_user where id = :u", user);
  }

  private long jobRows(UUID user) {
    return count("select count(*) from account_deletion where user_id = :u", user);
  }

  /** Rows in the four child tables that the final delete must empty for one user. */
  private long childRows(UUID user) {
    return count("select count(*) from body_weight_log where user_id = :u", user)
        + count("select count(*) from user_goal where user_id = :u", user)
        + count("select count(*) from user_feedback where user_id = :u", user)
        + count("select count(*) from update_message_ack where user_id = :u", user);
  }

  private void seedChildRows(UUID user) {
    jdbc.sql(
            "insert into body_weight_log (id, user_id, weight_kg, measured_at)"
                + " values (:id, :u, 70, now())")
        .param("id", UUID.randomUUID())
        .param("u", user)
        .update();
    jdbc.sql(
            "insert into user_goal (user_id, nutrient_code, daily_target, unit, origin)"
                + " values (:u, 'PROTEIN', 100, 'g', 'MANUAL')")
        .param("u", user)
        .update();
    jdbc.sql(
            "insert into user_feedback (id, user_id, message, status) values (:id, :u, 'hi', 'PENDING')")
        .param("id", UUID.randomUUID())
        .param("u", user)
        .update();
    UUID message = UUID.fromString("00000000-0000-0000-0000-00000000aa01");
    jdbc.sql(
            "insert into update_message (id, title, body, pushed_at) values (:id, 't', 'b', now())"
                + " on conflict (id) do nothing")
        .param("id", message)
        .update();
    jdbc.sql(
            "insert into update_message_ack (user_id, message_id, acknowledged_at)"
                + " values (:u, :m, now())")
        .param("u", user)
        .param("m", message)
        .update();
  }

  // ---- request, validation and the lock ----

  @Test
  void aWrongOrMissingConfirmIsRefusedAndWritesNothing() throws Exception {
    UUID user = signIn("sub-confirm");

    mockMvc
        .perform(
            delete("/api/users/me")
                .with(asUser(user))
                .contentType("application/json")
                .content("{\"confirm\":\"yes\"}"))
        .andExpect(status().isBadRequest());
    mockMvc
        .perform(delete("/api/users/me").with(asUser(user)))
        .andExpect(status().isBadRequest());

    assertThat(jobRows(user)).isZero();
    assertThat(lockedAt(user)).isNull();
    assertThat(Downstreams.AUTH.hits.get()).isZero();
  }

  @Test
  void aValidRequestReturns202AndARepeatReturnsTheSameBody() throws Exception {
    UUID user = signIn("sub-repeat");

    String first = requestDeletion(user);
    String second = requestDeletion(user);

    assertThat(second).isEqualTo(first);
    assertThat(first).contains("PENDING");
    assertThat(jobRows(user)).isEqualTo(1);
    assertThat(Downstreams.AUTH.hits.get()).as("refresh tokens revoked at the first step").isEqualTo(1);
  }

  @Test
  void rightAfterRequestTheProfileAnswers403AndSignInAnswers409() throws Exception {
    UUID user = signIn("sub-locked");
    requestDeletion(user);

    mockMvc
        .perform(get("/api/users/me").with(asUser(user)))
        .andExpect(status().isForbidden())
        .andExpect(resultContains("ACCOUNT_DELETION_PENDING"));
    mockMvc
        .perform(
            put("/api/users/me")
                .with(asUser(user))
                .contentType("application/json")
                .content("{\"displayName\":\"changed\"}"))
        .andExpect(status().isForbidden());
    mockMvc
        .perform(
            post("/api/users/internal/upsert")
                .header("X-Internal-Api-Key", KEY)
                .contentType("application/json")
                .content("{\"googleSub\":\"sub-locked\",\"email\":\"x@example.test\"}"))
        .andExpect(status().isConflict())
        .andExpect(resultContains("ACCOUNT_DELETION_PENDING"));
  }

  @Test
  void aPendingUserIsRefusedOnEveryOtherMethodAndARepeatDeleteChangesNothing() throws Exception {
    UUID user = signIn("sub-methods");
    requestDeletion(user);

    mockMvc.perform(post("/api/users/me/feedback").with(asUser(user)).contentType("application/json")
            .content("{}"))
        .andExpect(status().isForbidden());
    mockMvc.perform(post("/api/users/me/weight").with(asUser(user)).contentType("application/json")
            .content("{}"))
        .andExpect(status().isForbidden());
    mockMvc.perform(put("/api/users/me/goals").with(asUser(user)).contentType("application/json")
            .content("{}"))
        .andExpect(status().isForbidden());
    mockMvc.perform(post("/api/users/me/onboarding").with(asUser(user)).contentType("application/json")
            .content("{}"))
        .andExpect(status().isForbidden());
    mockMvc.perform(delete("/api/users/me/weight/00000000-0000-0000-0000-000000000001").with(asUser(user)))
        .andExpect(status().isForbidden());

    // The exemption is the exact method and path only, and the body is never a way to change the profile:
    // a repeat carrying a displayName is accepted as a repeat and the name is left alone.
    mockMvc.perform(delete("/api/users/me").with(asUser(user)).contentType("application/json")
            .content("{\"confirm\":\"DELETE\",\"displayName\":\"changed\"}"))
        .andExpect(status().isAccepted());
    assertThat(jdbc.sql("select display_name from app_user where id = :u").param("u", user)
            .query(String.class).single())
        .isEqualTo("sub-methods");
  }

  @Test
  void theInternalStateEndpointReportsActivePendingAndUnknownAndNeedsTheKey() throws Exception {
    UUID user = signIn("sub-state");

    mockMvc.perform(get("/api/users/internal/accounts/" + user + "/state").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isOk())
        .andExpect(resultContains("ACTIVE"));
    mockMvc.perform(get("/api/users/internal/accounts/" + user + "/state"))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/users/internal/accounts/" + user + "/state").header("X-Internal-Api-Key", "wrong"))
        .andExpect(status().isUnauthorized());
    mockMvc.perform(get("/api/users/internal/accounts/00000000-0000-0000-0000-00000000dead/state")
            .header("X-Internal-Api-Key", KEY))
        .andExpect(status().isNotFound());

    requestDeletion(user);
    mockMvc.perform(get("/api/users/internal/accounts/" + user + "/state").header("X-Internal-Api-Key", KEY))
        .andExpect(status().isOk())
        .andExpect(resultContains("PENDING"));
  }

  @Test
  void signInAfterCompletionCreatesANewUserAndNeverRecreatesTheOld() throws Exception {
    UUID old = signIn("sub-again");
    requestDeletion(old);
    Instant requested = requestedAt(old);
    worker.runOnce(requested.plusSeconds(60));
    worker.runOnce(sweepAfter(old).plusSeconds(1));
    assertThat(appUserRows(old)).isZero();

    UUID fresh = signIn("sub-again");

    assertThat(fresh).as("the same Google account gets a new user id").isNotEqualTo(old);
    assertThat(appUserRows(old)).as("the old profile is not recreated").isZero();
    assertThat(appUserRows(fresh)).isEqualTo(1);
  }

  @Test
  void theSweepIsScheduledAfterTheAccessTokenTtlPlusGrace() throws Exception {
    UUID user = signIn("sub-sweep-time");
    requestDeletion(user);

    assertThat(sweepAfter(user)).isEqualTo(requestedAt(user).plus(Duration.ofMinutes(20)));
  }

  // ---- completion ----

  @Test
  void allStubsSucceedAndTheJobCompletesOnlyAfterTheSweepWindow() throws Exception {
    UUID a = signIn("sub-a");
    UUID b = signIn("sub-b");
    seedChildRows(a);
    seedChildRows(b);
    requestDeletion(a);
    Instant requested = requestedAt(a);
    Instant sweep = sweepAfter(a);

    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);

    assertThat(completedAt(a)).as("not complete before the sweep").isNull();
    assertThat(Downstreams.AUTH.hits.get()).isEqualTo(1);
    assertThat(Downstreams.DIARY.hits.get()).isEqualTo(1);
    assertThat(Downstreams.HEALTH.hits.get()).isEqualTo(1);
    assertThat(Downstreams.TRAINING.hits.get()).isEqualTo(1);
    assertThat(Downstreams.FOOD.hits.get()).isEqualTo(1);
    assertThat(appUserRows(a)).as("profile still present before the sweep").isEqualTo(1);

    assertThat(worker.runOnce(sweep.plusSeconds(1))).isEqualTo(Outcome.RAN);

    assertThat(completedAt(a)).isNotNull();
    assertThat(Downstreams.AUTH.hits.get()).as("each stub called exactly twice").isEqualTo(2);
    assertThat(Downstreams.DIARY.hits.get()).isEqualTo(2);
    assertThat(Downstreams.HEALTH.hits.get()).isEqualTo(2);
    assertThat(Downstreams.TRAINING.hits.get()).isEqualTo(2);
    assertThat(Downstreams.FOOD.hits.get()).isEqualTo(2);
    assertThat(appUserRows(a)).isZero();
    assertThat(childRows(a)).as("all four child tables empty for the user").isZero();
    assertThat(appUserRows(b)).as("another user's profile remains").isEqualTo(1);
    assertThat(childRows(b)).as("another user's rows remain").isEqualTo(4);

    Downstreams.AUTH.keys.forEach(key -> assertThat(key).isEqualTo(KEY));
    Downstreams.TRAINING.keys.forEach(key -> assertThat(key).isEqualTo(KEY));
    Downstreams.TRAINING.methods.forEach(method -> assertThat(method).isEqualTo("DELETE"));
    Downstreams.TRAINING.paths.forEach(path -> assertThat(path).isEqualTo("/internal/users/" + a + "/data"));

    // A completed job is not run again.
    assertThat(worker.runOnce(sweep.plusSeconds(3600))).isEqualTo(Outcome.RAN);
    assertThat(Downstreams.DIARY.hits.get()).isEqualTo(2);
  }

  @Test
  void aTokenIssuedBeforeTheLockCannotWriteAfterTheProfileIsGone() throws Exception {
    UUID user = signIn("sub-stale");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    worker.runOnce(requested.plusSeconds(60));
    worker.runOnce(sweepAfter(user).plusSeconds(1));
    assertThat(appUserRows(user)).isZero();

    mockMvc
        .perform(
            put("/api/users/me")
                .with(asUser(user))
                .contentType("application/json")
                .content("{\"displayName\":\"ghost\"}"))
        .andExpect(status().is4xxClientError());

    assertThat(appUserRows(user)).as("the write did not recreate the profile").isZero();
  }

  // ---- failure contract ----

  @Test
  void aFailingServiceLeavesTheJobPendingAndTheAccountLockedThenRecovers() throws Exception {
    UUID user = signIn("sub-health-fail");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    Instant sweep = sweepAfter(user);
    Downstreams.HEALTH.status = 500;

    // First failure: backoff of one minute.
    worker.runOnce(requested.plusSeconds(60));

    assertThat(completedAt(user)).isNull();
    assertThat(stepDone(user, "diary_done_at")).isNotNull();
    assertThat(stepDone(user, "health_done_at")).as("the failing step").isNull();
    assertThat(stepDone(user, "food_done_at")).as("steps after the failure wait for the next run").isNull();
    assertThat(attempts(user)).isEqualTo(1);
    assertThat(lastError(user)).isEqualTo("HEALTH: HTTP 500");
    assertThat(lastError(user)).as("no identifier in the stored error").doesNotContain(user.toString());
    assertThat(nextAttemptAt(user)).isEqualTo(requested.plusSeconds(120));
    assertThat(lockedAt(user)).as("still locked").isNotNull();
    assertThat(appUserRows(user)).as("profile kept while pending").isEqualTo(1);

    // Second failure: backoff doubles to two minutes.
    worker.runOnce(requested.plusSeconds(120));
    assertThat(attempts(user)).isEqualTo(2);
    assertThat(nextAttemptAt(user)).isEqualTo(requested.plusSeconds(240));

    // Recovery: the health step completes; the sweep is still to come.
    Downstreams.HEALTH.status = 204;
    worker.runOnce(requested.plusSeconds(240));
    assertThat(stepDone(user, "health_done_at")).isNotNull();
    assertThat(completedAt(user)).isNull();
    assertThat(nextAttemptAt(user)).isEqualTo(sweep);

    worker.runOnce(sweep.plusSeconds(1));
    assertThat(completedAt(user)).isNotNull();
    assertThat(appUserRows(user)).isZero();
    assertThat(Downstreams.HEALTH.hits.get()).as("1 fail, 1 fail, 1 ok, 1 sweep").isEqualTo(4);
    assertThat(Downstreams.TRAINING.hits.get())
        .as("not called when health fails; 1 ok, 1 sweep")
        .isEqualTo(2);
  }

  @Test
  void aFailingTrainingServiceKeepsTheHealthStepOpenThenRecoversAndSweepCoversTraining()
      throws Exception {
    UUID user = signIn("sub-training-fail");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    Instant sweep = sweepAfter(user);
    Downstreams.TRAINING.status = 500;

    worker.runOnce(requested.plusSeconds(60));

    assertThat(completedAt(user)).isNull();
    assertThat(stepDone(user, "diary_done_at")).isNotNull();
    assertThat(stepDone(user, "health_done_at"))
        .as("health step stays open while training fails")
        .isNull();
    assertThat(stepDone(user, "food_done_at"))
        .as("steps after HEALTH wait for the next run")
        .isNull();
    assertThat(attempts(user)).isEqualTo(1);
    assertThat(lastError(user)).isEqualTo("HEALTH: HTTP 500");
    assertThat(lastError(user)).as("no identifier in the stored error").doesNotContain(user.toString());
    assertThat(nextAttemptAt(user)).isEqualTo(requested.plusSeconds(120));
    assertThat(appUserRows(user)).as("profile kept while pending").isEqualTo(1);

    // Recovery: both health and training return 204; HEALTH step completes and waits for sweep.
    Downstreams.TRAINING.status = 204;
    worker.runOnce(requested.plusSeconds(120));
    assertThat(stepDone(user, "health_done_at")).isNotNull();
    assertThat(stepDone(user, "food_done_at")).isNotNull();
    assertThat(completedAt(user)).isNull();
    assertThat(nextAttemptAt(user)).isEqualTo(sweep);

    // Sweep fails if training fails during the sweep.
    Downstreams.TRAINING.status = 500;
    worker.runOnce(sweep.plusSeconds(1));
    assertThat(completedAt(user)).isNull();
    assertThat(appUserRows(user)).isEqualTo(1);
    assertThat(lastError(user)).isEqualTo("sweep HEALTH: HTTP 500");
    assertThat(attempts(user)).isEqualTo(2);
    assertThat(nextAttemptAt(user)).isEqualTo(sweep.plusSeconds(121));

    // Sweep recovery finishes the job.
    Downstreams.TRAINING.status = 204;
    worker.runOnce(sweep.plusSeconds(121));
    assertThat(completedAt(user)).isNotNull();
    assertThat(appUserRows(user)).isZero();
    assertThat(Downstreams.HEALTH.hits.get()).as("1 ok, 1 ok, 1 sweep fail, 1 sweep ok").isEqualTo(4);
    assertThat(Downstreams.TRAINING.hits.get()).as("1 fail, 1 ok, 1 sweep fail, 1 sweep ok").isEqualTo(4);
  }

  @Test
  void aWorkerCrashBetweenStepsResumesWithoutRepeatingFinishedSteps() throws Exception {
    UUID user = signIn("sub-crash");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    Instant sweep = sweepAfter(user);
    Downstreams.FOOD.status = 500;

    // The run stops at food. Diary and health are saved as done before it fails.
    worker.runOnce(requested.plusSeconds(60));
    assertThat(stepDone(user, "diary_done_at")).isNotNull();
    assertThat(stepDone(user, "health_done_at")).isNotNull();
    assertThat(stepDone(user, "food_done_at")).isNull();

    // A fresh run (the process came back) finishes food and waits for the sweep.
    Downstreams.FOOD.status = 204;
    worker.runOnce(requested.plusSeconds(120));

    assertThat(Downstreams.AUTH.hits.get()).as("auth: sync call only").isEqualTo(1);
    assertThat(Downstreams.DIARY.hits.get()).as("diary not repeated before the sweep").isEqualTo(1);
    assertThat(Downstreams.HEALTH.hits.get()).as("health not repeated before the sweep").isEqualTo(1);
    assertThat(Downstreams.TRAINING.hits.get()).as("training not repeated before the sweep").isEqualTo(1);
    assertThat(Downstreams.FOOD.hits.get()).as("food: one failure, one success").isEqualTo(2);
    assertThat(completedAt(user)).isNull();

    worker.runOnce(sweep.plusSeconds(1));
    assertThat(completedAt(user)).isNotNull();
  }

  @Test
  void twoWorkersAtOnceNeverDoTheSameWorkTwice() throws Exception {
    UUID user = signIn("sub-two-workers");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    Downstreams.DIARY.arrived = new java.util.concurrent.CountDownLatch(1);
    Downstreams.DIARY.release = new java.util.concurrent.CountDownLatch(1);

    ExecutorService pool = Executors.newSingleThreadExecutor();
    try {
      Future<Outcome> first = pool.submit(() -> worker.runOnce(requested.plusSeconds(60)));
      assertThat(Downstreams.DIARY.arrived.await(10, TimeUnit.SECONDS)).isTrue();

      // The first worker holds the advisory lock while it waits on diary.
      Outcome second = worker.runOnce(requested.plusSeconds(60));

      Downstreams.DIARY.release.countDown();
      assertThat(first.get(15, TimeUnit.SECONDS)).isEqualTo(Outcome.RAN);
      assertThat(second).isEqualTo(Outcome.SKIPPED_LOCKED);
      assertThat(Downstreams.DIARY.hits.get()).isEqualTo(1);
    } finally {
      pool.shutdownNow();
      Downstreams.DIARY.arrived = null;
      Downstreams.DIARY.release = null;
    }
  }

  @Test
  void aJobPendingForLongerThanADayIsLoggedAtError(CapturedOutput output) throws Exception {
    UUID user = signIn("sub-alert");
    requestDeletion(user);
    Instant requested = requestedAt(user);
    Downstreams.HEALTH.status = 500;

    worker.runOnce(requested.plus(Duration.ofHours(25)));

    assertThat(output.getAll())
        .contains("ERROR")
        .contains("account deletion has been pending for more than");
    assertThat(output.getAll()).as("no identifier in the log").doesNotContain(user.toString());
  }

  // ---- the job row itself ----

  @Test
  void theJobRowHasOnlyIdentifiersAndTimestampsAndNoForeignKey() {
    List<String> columns =
        jdbc.sql(
                "select column_name from information_schema.columns"
                    + " where table_name = 'account_deletion' order by column_name")
            .query(String.class)
            .list();
    assertThat(columns)
        .containsExactly(
            "attempts",
            "auth_done_at",
            "completed_at",
            "diary_done_at",
            "food_done_at",
            "health_done_at",
            "last_error",
            "next_attempt_at",
            "requested_at",
            "sweep_after",
            "user_id");

    long foreignKeys =
        jdbc.sql(
                "select count(*) from information_schema.table_constraints"
                    + " where table_name = 'account_deletion' and constraint_type = 'FOREIGN KEY'")
            .query(Long.class)
            .single();
    assertThat(foreignKeys).as("the job outlives the profile, so no foreign key").isZero();
  }

  private org.springframework.test.web.servlet.ResultMatcher resultContains(String text) {
    return result -> assertThat(result.getResponse().getContentAsString()).contains(text);
  }
}
