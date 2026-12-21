package com.nutritrack.auth.client;

import com.nutritrack.auth.config.AuthProperties;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

@Component
public class UserProfileClient {

  private final WebClient webClient;
  private final AuthProperties properties;

  public UserProfileClient(WebClient.Builder builder, AuthProperties properties) {
    this.properties = properties;
    this.webClient = builder.baseUrl(properties.userServiceUrl()).build();
  }

  /**
   * Upserts the account. A pending deletion comes back as 409 and is raised as AccountDeletionPendingException, so no
   * tokens are issued. Any other failure keeps its existing mapping in ApiExceptionHandler.
   */
  public UpsertedUser upsert(String googleSub, String email, String displayName, String avatarUrl) {
    Map<String, Object> body =
        Map.of(
            "googleSub", googleSub,
            "email", email,
            "displayName", displayName == null ? "" : displayName,
            "avatarUrl", avatarUrl == null ? "" : avatarUrl);

    Map<String, Object> response =
        webClient
            .post()
            .uri("/api/users/internal/upsert")
            .contentType(MediaType.APPLICATION_JSON)
            .header("X-Internal-Api-Key", properties.internalApiKey())
            .bodyValue(body)
            .retrieve()
            .onStatus(
                status -> status.value() == 409,
                response409 -> Mono.error(new AccountDeletionPendingException()))
            .bodyToMono(new ParameterizedTypeReference<Map<String, Object>>() {})
            .block();

    if (response == null || response.get("id") == null) {
      throw new IllegalStateException("user-profile-service upsert returned empty response");
    }
    return new UpsertedUser(
        UUID.fromString(String.valueOf(response.get("id"))),
        String.valueOf(response.get("email")),
        String.valueOf(response.getOrDefault("role", "USER")));
  }

  /**
   * True when the account is locked for deletion. An unknown account is UnknownAccountException. Any failure to ask is
   * an error, never "not pending": the caller fails closed.
   */
  public boolean deletionPending(UUID userId) {
    Map<String, Object> response =
        webClient
            .get()
            .uri("/api/users/internal/accounts/{id}/state", userId)
            .header("X-Internal-Api-Key", properties.internalApiKey())
            .retrieve()
            .onStatus(
                status -> status.value() == 404,
                response404 -> Mono.error(new UnknownAccountException()))
            .bodyToMono(new ParameterizedTypeReference<Map<String, Object>>() {})
            .block();
    if (response == null || !(response.get("state") instanceof String state)) {
      throw new IllegalStateException("user-profile-service account state returned empty response");
    }
    return "PENDING".equals(state);
  }

  public record UpsertedUser(UUID id, String email, String role) {}
}
