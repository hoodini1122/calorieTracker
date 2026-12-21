package com.nutritrack.food.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nutritrack.food.nevo.NevoMatchRequest;
import com.nutritrack.food.nevo.NevoUnavailableException;
import com.nutritrack.food.nevo.RestNevoClient;
import com.sun.net.httpserver.HttpServer;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

/**
 * Outbound internal key. A blank key is never sent as a working credential: when the feature that uses it is on, the
 * service refuses to start; when a blank key is used anyway, the upstream refuses it with 401 and the client throws.
 */
class OutboundInternalKeyTest {

  private HttpServer upstream;
  private final List<String> seenKeys = Collections.synchronizedList(new ArrayList<>());

  @BeforeEach
  void startUpstream() throws IOException {
    upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    upstream.createContext(
        "/",
        exchange -> {
          // The header is present with an empty value when the client sends a blank key; getFirst returns "".
          List<String> values = exchange.getRequestHeaders().get("X-Internal-Api-Key");
          seenKeys.add(values == null ? null : values.get(0));
          exchange.sendResponseHeaders(401, -1);
          exchange.close();
        });
    upstream.start();
  }

  @AfterEach
  void stopUpstream() {
    upstream.stop(0);
  }

  private String baseUrl() {
    return "http://127.0.0.1:" + upstream.getAddress().getPort();
  }

  @Test
  void enrichmentEnabledWithABlankKeyRefusesToStart() {
    FoodProperties properties = properties(true, "", false, "");
    assertThatThrownBy(
            () ->
                new EnrichmentClientConfig()
                    .enrichmentClient(properties, CircuitBreaker.ofDefaults("enrichment-test")))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("ENRICHMENT_ENABLED=true requires INTERNAL_API_KEY");
  }

  @Test
  void nevoEnabledWithABlankKeyRefusesToStart() {
    FoodProperties properties = properties(false, "", true, "");
    assertThatThrownBy(
            () -> new NevoClientConfig().nevoClient(RestClient.builder(), properties))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("NEVO_ESTIMATE_ENABLED=true requires INTERNAL_API_KEY");
  }

  @Test
  void disabledFeaturesWithABlankKeyStartNormally() {
    FoodProperties properties = properties(false, "", false, "");
    new EnrichmentClientConfig().enrichmentClient(properties, CircuitBreaker.ofDefaults("enrichment-test"));
    new NevoClientConfig().nevoClient(RestClient.builder(), properties);
  }

  @Test
  void aBlankNevoKeyIsSentBlankAndTheUpstreamRefusesItWithAnError() {
    RestNevoClient client =
        new RestNevoClient(RestClient.builder().baseUrl(baseUrl()).build(), "");

    assertThatThrownBy(() -> client.matchBest(new NevoMatchRequest("oats", null, null, List.of(), null, List.of()))).isInstanceOf(NevoUnavailableException.class);
    assertThat(seenKeys).hasSize(1);
    assertThat(seenKeys.get(0)).as("blank key sent as blank, never a default").isNullOrEmpty();
  }

  @Test
  void aConfiguredNevoKeyIsTheOneSent() {
    RestNevoClient client =
        new RestNevoClient(RestClient.builder().baseUrl(baseUrl()).build(), "configured-key");

    assertThatThrownBy(() -> client.matchBest(new NevoMatchRequest("oats", null, null, List.of(), null, List.of()))).isInstanceOf(NevoUnavailableException.class);
    assertThat(seenKeys).containsExactly("configured-key");
  }

  private static FoodProperties properties(
      boolean enrichmentEnabled, String enrichmentKey, boolean nevoEnabled, String nevoKey) {
    return new FoodProperties(
        null,
        null,
        null,
        null,
        null,
        new FoodProperties.Enrichment(enrichmentEnabled, "http://127.0.0.1:9", enrichmentKey, null),
        new FoodProperties.Nevo(nevoEnabled, "http://127.0.0.1:9", nevoKey));
  }
}
