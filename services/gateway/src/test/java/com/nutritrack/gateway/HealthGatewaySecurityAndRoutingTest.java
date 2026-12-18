package com.nutritrack.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nutritrack.gateway.config.GatewayStartupValidator;
import java.net.URI;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteDefinition;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.context.ApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Flux;

@SpringBootTest
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:9/jwks",
      "AUTH_SERVICE_URL=http://127.0.0.1:8081",
      "USER_SERVICE_URL=http://127.0.0.1:8082",
      "FOOD_SERVICE_URL=http://127.0.0.1:8083",
      "DIARY_SERVICE_URL=http://127.0.0.1:8084",
      "NEVO_SERVICE_URL=http://127.0.0.1:8085",
      "HEALTH_SERVICE_URL=http://127.0.0.1:8087"
    })
class HealthGatewaySecurityAndRoutingTest {

  @Autowired private ApplicationContext applicationContext;

  @Autowired private RouteLocator routeLocator;

  @Test
  void apiHealthRequiresJwtThroughGatewaySecurityChain() {
    WebTestClient client = WebTestClient.bindToApplicationContext(applicationContext).build();

    client.get().uri("/api/health/sync/status").exchange().expectStatus().isUnauthorized();
  }

  @Test
  void resolvesApiDocsHealthRoute() {
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.get("/api-docs/health").build());

    Route matched =
        routeLocator
            .getRoutes()
            .filterWhen(route -> route.getPredicate().apply(exchange))
            .next()
            .block();

    assertThat(matched).isNotNull();
    assertThat(matched.getId()).isEqualTo("health-api-docs");
    assertThat(matched.getUri().toString()).isEqualTo("http://127.0.0.1:8087");
  }

  @Test
  void gatewayStartupValidatorValidatesHealthServiceRouteOnRailway() {
    RouteDefinition healthRoute = new RouteDefinition();
    healthRoute.setId("health-service");
    healthRoute.setUri(URI.create("http://health-service.railway.internal:8080"));
    RouteDefinitionLocator okLocator = () -> Flux.just(healthRoute);

    Environment railwayEnv =
        new MockEnvironment()
            .withProperty("RAILWAY_ENVIRONMENT", "production")
            .withProperty(
                "spring.security.oauth2.resourceserver.jwt.jwk-set-uri",
                "http://auth-service.railway.internal:8080/.well-known/jwks.json");

    assertThatCode(() -> new GatewayStartupValidator(okLocator, railwayEnv).validateRouteTargets())
        .doesNotThrowAnyException();

    RouteDefinition localhostHealth = new RouteDefinition();
    localhostHealth.setId("health-service");
    localhostHealth.setUri(URI.create("http://localhost:8087"));
    RouteDefinitionLocator badLocator = () -> Flux.just(localhostHealth);

    assertThatThrownBy(
            () -> new GatewayStartupValidator(badLocator, railwayEnv).validateRouteTargets())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("HEALTH_SERVICE_URL")
        .hasMessageContaining("http://health-service.railway.internal:8080");
  }
}
