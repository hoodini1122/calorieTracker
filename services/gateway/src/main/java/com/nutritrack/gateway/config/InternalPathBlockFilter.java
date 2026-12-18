package com.nutritrack.gateway.config;

import java.nio.charset.StandardCharsets;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.PathContainer;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.util.UriUtils;
import reactor.core.publisher.Mono;

/**
 * Internal endpoints are never routed. Any request whose path has an {@code internal} segment answers 404 before a
 * route is proxied, so {@code /api/users/internal/upsert} (which the {@code /api/users/**} route would otherwise
 * forward) and every {@code /internal/**} path stay inside the cluster. Services protect their internal endpoints
 * with X-Internal-Api-Key; this filter makes sure the public edge never carries them.
 *
 * <p>Layers. This filter only runs for requests that match a route. Some encoded or normalised paths are refused
 * earlier, by the request firewall, before routing; those cases do not prove this filter. A path with no matching
 * route (such as {@code /internal/**} today) gets 404 from Spring and never reaches this filter. Adding a catch-all
 * route such as {@code /**} would make that path reach this filter or be proxied: treat any new route as a trigger
 * to re-run the gateway routing tests.
 */
@Component
public class InternalPathBlockFilter implements GlobalFilter, Ordered {

  private static final String BODY = "{\"error\":\"Not found\"}";
  private static final int MAX_DECODE_PASSES = 4;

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

  /**
   * True when any segment of the request path, read the way the router reads it, is {@code internal}.
   *
   * <p>Policy: any segment, at any depth, case-insensitive. The router's own view is checked first:
   * {@link PathContainer#parsePath(String)} gives each segment decoded with path parameters removed, which is what
   * {@code Path=} predicates match. The full path is then decoded until it stops changing (so double-encoded input is
   * caught too) and split on both slash styles and {@code ;}. A path that cannot be decoded is treated as a match:
   * the gateway refuses what it cannot read rather than proxy it.
   */
  public static boolean hasInternalSegment(String rawPath) {
    if (rawPath == null) {
      return false;
    }
    try {
      for (PathContainer.Element element : PathContainer.parsePath(rawPath).elements()) {
        if (element instanceof PathContainer.PathSegment segment && isInternal(segment.valueToMatch())) {
          return true;
        }
      }
      String decoded = rawPath;
      for (int pass = 0; pass < MAX_DECODE_PASSES; pass++) {
        String next = UriUtils.decode(decoded, StandardCharsets.UTF_8);
        if (next.equals(decoded)) {
          break;
        }
        decoded = next;
      }
      for (String segment : decoded.split("[/\\\\]")) {
        if (isInternal(segment.split(";", 2)[0])) {
          return true;
        }
      }
      return false;
    } catch (IllegalArgumentException malformed) {
      return true;
    }
  }

  private static boolean isInternal(String segment) {
    String value = segment.strip();
    while (value.endsWith(".")) {
      value = value.substring(0, value.length() - 1).strip();
    }
    return "internal".equalsIgnoreCase(value);
  }

  @Override
  public int getOrder() {
    return Ordered.HIGHEST_PRECEDENCE;
  }
}
