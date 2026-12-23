package com.nutritrack.user.service;

import com.nutritrack.user.config.AccountDeletionProperties;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * Calls the internal per-user endpoints with the shared key. The {@code HEALTH} step calls health-service then
 * training-service and completes only when both return 2xx. Every call is idempotent on the other side, so the worker
 * may repeat any of them. A failure is reported with a step name and an HTTP status or exception class only: no
 * response body and no identifier is put into the error.
 */
@Component
public class InternalDeleteClient {

  public enum Step {
    AUTH,
    DIARY,
    FOOD,
    HEALTH
  }

  private final RestClient auth;
  private final RestClient diary;
  private final RestClient food;
  private final RestClient health;
  private final RestClient training;

  public InternalDeleteClient(AccountDeletionProperties properties) {
    this.auth = client(properties.authUrl());
    this.diary = client(properties.diaryUrl());
    this.food = client(properties.foodUrl());
    this.health = client(properties.healthUrl());
    this.training = client(properties.trainingUrl());
  }

  private static RestClient client(String baseUrl) {
    return RestClient.builder().baseUrl(baseUrl).build();
  }

  /** Runs one step. Returns normally on 2xx; throws StepFailedException otherwise. */
  public void run(Step step, UUID userId, String internalApiKey) {
    try {
      switch (step) {
        case AUTH ->
            call(auth, HttpMethod.POST, "/internal/users/" + userId + "/revoke-tokens", internalApiKey);
        case DIARY -> call(diary, HttpMethod.DELETE, "/internal/users/" + userId + "/data", internalApiKey);
        case FOOD -> call(food, HttpMethod.DELETE, "/internal/users/" + userId + "/data", internalApiKey);
        case HEALTH -> {
          call(health, HttpMethod.DELETE, "/internal/users/" + userId + "/data", internalApiKey);
          call(training, HttpMethod.DELETE, "/internal/users/" + userId + "/data", internalApiKey);
        }
      }
    } catch (RestClientException ex) {
      throw new StepFailedException(step, ex);
    }
  }

  private static void call(RestClient client, HttpMethod method, String path, String key) {
    client
        .method(method)
        .uri(path)
        .header("X-Internal-Api-Key", key)
        .accept(MediaType.APPLICATION_JSON)
        .retrieve()
        .toBodilessEntity();
  }

  /** Carries the step and a sanitised reason, never the response body. */
  public static final class StepFailedException extends RuntimeException {
    private final Step step;

    StepFailedException(Step step, Throwable cause) {
      super(describe(cause), cause);
      this.step = step;
    }

    public Step step() {
      return step;
    }

    private static String describe(Throwable cause) {
      if (cause instanceof org.springframework.web.client.RestClientResponseException response) {
        return "HTTP " + response.getStatusCode().value();
      }
      return cause.getClass().getSimpleName();
    }
  }
}
