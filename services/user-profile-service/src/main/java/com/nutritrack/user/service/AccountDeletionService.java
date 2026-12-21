package com.nutritrack.user.service;

import com.nutritrack.user.config.AccountDeletionProperties;
import com.nutritrack.user.domain.AccountDeletion;
import com.nutritrack.user.domain.AccountDeletionRepository;
import com.nutritrack.user.domain.AppUser;
import com.nutritrack.user.domain.AppUserRepository;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Records a deletion request. The account is locked and the job is inserted in one transaction, so there is never a
 * usable account without a job to finish it.
 */
@Service
public class AccountDeletionService {

  private static final org.slf4j.Logger log =
      org.slf4j.LoggerFactory.getLogger(AccountDeletionService.class);

  private final AppUserRepository users;
  private final AccountDeletionRepository jobs;
  private final AccountDeletionProperties properties;
  private final InternalDeleteClient client;
  private final String internalApiKey;

  public AccountDeletionService(
      AppUserRepository users,
      AccountDeletionRepository jobs,
      AccountDeletionProperties properties,
      InternalDeleteClient client,
      com.nutritrack.user.config.UserProperties userProperties) {
    this.users = users;
    this.jobs = jobs;
    this.properties = properties;
    this.client = client;
    this.internalApiKey = userProperties.internalApiKey();
  }

  /**
   * Locks the account and records the job. Idempotent: a second request returns the job from the first, with the same
   * requested time.
   */
  @Transactional
  public AccountDeletion request(UUID userId, Instant now) {
    AppUser user =
        users
            .findById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    if (user.getDeletionRequestedAt() == null) {
      user.setDeletionRequestedAt(now);
      users.save(user);
    }
    Instant requestedAt = user.getDeletionRequestedAt();
    return jobs.findById(userId)
        .orElseGet(
            () ->
                jobs.save(
                    new AccountDeletion(
                        userId,
                        requestedAt,
                        requestedAt
                            .plus(properties.accessTokenTtl())
                            .plus(properties.sweepGrace()))));
  }

  /**
   * First step, run right after the request commits. Best effort: a failure leaves auth_done_at unset, and the worker
   * retries it. Nothing about the failure is returned to the caller.
   */
  public void revokeRefreshTokensNow(UUID userId) {
    AccountDeletion job = jobs.findById(userId).orElse(null);
    if (job == null || job.getAuthDoneAt() != null) {
      return;
    }
    if (internalApiKey == null || internalApiKey.isBlank()) {
      // Never call with an empty key; the worker records the missing key as the job's error.
      return;
    }
    try {
      client.run(InternalDeleteClient.Step.AUTH, userId, internalApiKey);
      job.setAuthDoneAt(Instant.now());
      jobs.save(job);
    } catch (RuntimeException ex) {
      // The request is already committed; the worker repeats this step, so a failure here must not become a 500.
      log.warn("account deletion: refresh-token revoke deferred to the worker ({})", ex.getClass().getSimpleName());
    }
  }
}
