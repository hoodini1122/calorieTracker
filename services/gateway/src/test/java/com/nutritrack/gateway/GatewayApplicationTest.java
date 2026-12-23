package com.nutritrack.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.cloud.gateway.route.Route;
import org.springframework.cloud.gateway.route.RouteDefinitionLocator;
import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.context.TestPropertySource;

@SpringBootTest
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:9/jwks",
      "AUTH_SERVICE_URL=http://127.0.0.1:8081",
      "USER_SERVICE_URL=http://127.0.0.1:8082",
      "FOOD_SERVICE_URL=http://127.0.0.1:8083",
      "DIARY_SERVICE_URL=http://127.0.0.1:8084",
      "NEVO_SERVICE_URL=http://127.0.0.1:8085",
      "HEALTH_SERVICE_URL=http://127.0.0.1:8087",
      "TRAINING_SERVICE_URL=http://127.0.0.1:8089"
    })
class GatewayApplicationTest {

  @Autowired private RouteDefinitionLocator routeDefinitionLocator;

  @Autowired private RouteLocator routeLocator;

  @Test
  void loadsAuthAndUserRoutes() {
    var ids =
        routeDefinitionLocator
            .getRouteDefinitions()
            .map(def -> def.getId())
            .collectList()
            .block();
    assertThat(ids)
        .contains(
            "auth-service",
            "user-profile-service",
            "food-catalog-service",
            "diary-service",
            "diary-api-docs",
            "nevo-service",
            "nevo-api-docs",
            "health-service",
            "health-api-docs",
            "training-service",
            "training-api-docs");
  }

  @Test
  void resolvesApiHealthPathToHealthServiceRoute() {
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.get("/api/health/x").build());

    Route matched =
        routeLocator
            .getRoutes()
            .filterWhen(route -> route.getPredicate().apply(exchange))
            .next()
            .block();

    assertThat(matched).isNotNull();
    assertThat(matched.getId()).isEqualTo("health-service");
    assertThat(matched.getUri().toString()).isEqualTo("http://127.0.0.1:8087");
  }

  @Test
  void resolvesApiTrainingPathToTrainingServiceRoute() {
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.get("/api/training/exercises").build());

    Route matched =
        routeLocator
            .getRoutes()
            .filterWhen(route -> route.getPredicate().apply(exchange))
            .next()
            .block();

    assertThat(matched).isNotNull();
    assertThat(matched.getId()).isEqualTo("training-service");
    assertThat(matched.getUri().toString()).isEqualTo("http://127.0.0.1:8089");
  }
}
