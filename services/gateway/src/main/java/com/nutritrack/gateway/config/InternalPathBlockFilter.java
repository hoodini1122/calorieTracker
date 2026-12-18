package com.nutritrack.gateway.config;

import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * Internal endpoints are never routed. Any request whose path has an {@code internal} segment answers 404 before a
 * route is proxied, so {@code /api/users/internal/upsert} (which the {@code /api/users/**} route would otherwise
 * forward) and every {@code /internal/**} path stay inside the cluster. Services protect their internal endpoints
 * with X-Internal-Api-Key; this filter makes sure the public edge never carries them.
 */
@Component
public class InternalPathBlockFilter implements GlobalFilter, Ordered {

  private static final String BODY = "{\"error\":\"Not found\"}";

  @Override
  public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
    if (hasInternalSegment(exchange.getRequest().getURI().getRawPath())) {
      exchange.getResponse().setStatusCode(HttpStatus.NOT_FOUND);
      exchange.getResponse().getHeaders().setContentType(MediaType.APPLICATION_JSON);
      return exchange.getResponse().writeWith(
          Mono.just(exchange.getResponse().bufferFactory().wrap(BODY.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
    }
    return chain.filter(exchange);
  }

  public static boolean hasInternalSegment(String rawPath) {
    if (rawPath == null) {
      return false;
    }
    for (String segment : rawPath.split("/")) {
      if ("internal".equalsIgnoreCase(segment)) {
        return true;
      }
    }
    return false;
  }

  @Override
  public int getOrder() {
    return Ordered.HIGHEST_PRECEDENCE;
  }
}
