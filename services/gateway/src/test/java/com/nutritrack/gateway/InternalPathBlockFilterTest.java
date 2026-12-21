package com.nutritrack.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import com.nutritrack.gateway.config.InternalPathBlockFilter;
import java.net.URI;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * Filter-level tests. These call {@link InternalPathBlockFilter#filter} directly: no security chain and no router is
 * in the path, so a pass here means the filter alone refuses the request. The end-to-end tests in
 * {@code GatewayInternalRoutingTest} name which layer refused each case.
 */
class InternalPathBlockFilterTest {

  private final InternalPathBlockFilter filter = new InternalPathBlockFilter();

  @Test
  void internalPathsAnswer404AndNeverReachTheChain() {
    for (String path : new String[] {"/api/users/internal/upsert", "/internal/users/x/data", "/internal/nevo/import"}) {
      MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.delete(path).build());
      boolean[] chained = {false};
      GatewayFilterChain chain = ex -> {
        chained[0] = true;
        return Mono.empty();
      };

      filter.filter(exchange, chain).block();

      assertThat(exchange.getResponse().getStatusCode()).as(path).isEqualTo(HttpStatus.NOT_FOUND);
      assertThat(chained[0]).as("not routed: " + path).isFalse();
    }
  }

  @Test
  void publicPathsPassThrough() {
    for (String path : new String[] {"/api/users/me", "/api/diary/entries", "/api/users/me/goals"}) {
      MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get(path).build());
      boolean[] chained = {false};
      filter.filter(exchange, ex -> {
        chained[0] = true;
        return Mono.empty();
      }).block();

      assertThat(chained[0]).as(path).isTrue();
    }
  }

  /** The nine variants the filter must catch on its own, with the exact request path kept raw. */
  @ParameterizedTest
  @ValueSource(
      strings = {
        "/api/users/%69nternal/upsert",
        "/api/users/%2569nternal/upsert",
        "/api/users/%2Finternal/upsert",
        "/api//internal/upsert",
        "/api/users/./internal/upsert",
        "/api/users/x/../internal/upsert",
        "/api/users/internal;jsessionid=1/upsert",
        "/api/users/internal./upsert",
        "/api/users/INTERNAL/upsert"
      })
  void theFilterAloneRefusesEveryEncodedOrNormalisedVariant(String path) {
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.method(HttpMethod.POST, URI.create(path)).build());
    boolean[] chained = {false};

    filter.filter(exchange, ex -> {
          chained[0] = true;
          return Mono.empty();
        })
        .block();

    assertThat(exchange.getResponse().getStatusCode()).as(path).isEqualTo(HttpStatus.NOT_FOUND);
    assertThat(chained[0]).as("not routed: " + path).isFalse();
  }

  @ParameterizedTest
  @ValueSource(strings = {"/api/users/%ZZ/upsert", "/api/users/%/upsert"})
  void undecodablePathsFailClosed(String path) {
    assertThat(InternalPathBlockFilter.hasInternalSegment(path)).as(path).isTrue();
  }

  @Test
  void segmentMatchIsExactNotASubstring() {
    assertThat(InternalPathBlockFilter.hasInternalSegment("/api/internalish/x")).isFalse();
    assertThat(InternalPathBlockFilter.hasInternalSegment("/api/users/internal/upsert")).isTrue();
    assertThat(InternalPathBlockFilter.hasInternalSegment("/INTERNAL/x")).isTrue();
  }
}
