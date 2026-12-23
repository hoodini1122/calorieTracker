package com.nutritrack.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;

import com.nutritrack.user.service.AccountDeletionWorker;
import com.nutritrack.user.service.AccountDeletionWorker.Outcome;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/**
 * With no internal key configured, the worker never calls a downstream service with an empty key. It records the
 * missing key as the job's error and leaves the account locked.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.user.internal-api-key="
    })
class AccountDeletionBlankKeyTest {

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
    jdbc.sql("delete from account_deletion").update();
    jdbc.sql("delete from app_user").update();
  }

  @Test
  void aBlankKeyMakesTheWorkerFailTheJobWithoutCallingAnyService() throws Exception {
    UUID user = UUID.fromString("00000000-0000-0000-0000-00000000b1a0");
    jdbc.sql(
            "insert into app_user (id, google_sub, email, display_name, role, objective, created_at)"
                + " values (:id, 'sub-blank', 'b@example.test', 'b', 'USER', 'MAINTAIN', now())")
        .param("id", user)
        .update();

    mockMvc
        .perform(
            delete("/api/users/me")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(user.toString())))
                .contentType("application/json")
                .content("{\"confirm\":\"DELETE\"}"))
        .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isAccepted());

    Instant requested =
        jdbc.sql("select requested_at from account_deletion where user_id = :u")
            .param("u", user)
            .query(Timestamp.class)
            .single()
            .toInstant();

    assertThat(worker.runOnce(requested.plusSeconds(60))).isEqualTo(Outcome.RAN);

    assertThat(Downstreams.AUTH.hits.get()).as("no call, not even the first step").isZero();
    assertThat(Downstreams.DIARY.hits.get()).isZero();
    assertThat(Downstreams.HEALTH.hits.get()).isZero();
    assertThat(Downstreams.TRAINING.hits.get()).isZero();
    assertThat(Downstreams.FOOD.hits.get()).isZero();

    List<String> error =
        jdbc.sql("select last_error from account_deletion where user_id = :u")
            .param("u", user)
            .query(String.class)
            .list();
    assertThat(error).containsExactly("INTERNAL_API_KEY is not set");
    assertThat(
            jdbc.sql("select completed_at from account_deletion where user_id = :u")
                .param("u", user)
                .query(Timestamp.class)
                .list()
                .get(0))
        .isNull();
    assertThat(
            jdbc.sql("select count(*) from app_user where id = :u")
                .param("u", user)
                .query(Long.class)
                .single())
        .as("profile kept, account still locked")
        .isEqualTo(1);
  }
}
