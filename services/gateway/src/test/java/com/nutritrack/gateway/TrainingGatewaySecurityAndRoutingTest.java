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
      "HEALTH_SERVICE_URL=http://127.0.0.1:8087",
      "TRAINING_SERVICE_URL=http://127.0.0.1:8089"
    })
class TrainingGatewaySecurityAndRoutingTest {

  @Autowired private ApplicationContext applicationContext;

  @Autowired private RouteLocator routeLocator;

  @Autowired private Environment environment;

  @Test
  void apiTrainingRequiresJwtThroughGatewaySecurityChain() {
    WebTestClient client = WebTestClient.bindToApplicationContext(applicationContext).build();

    client.get().uri("/api/training/exercises").exchange().expectStatus().isUnauthorized();
  }

  @Test
  void corsPreflightAllowsTrainingRequestsFromConfiguredOrigin() {
    WebTestClient client =
        WebTestClient.bindToApplicationContext(applicationContext)
            .configureClient()
            .baseUrl("http://localhost:8080")
            .build();

    client
        .options()
        .uri("/api/training/plans")
        .header("Origin", "http://localhost:5173")
        .header("Access-Control-Request-Method", "PUT")
        .header("Access-Control-Request-Headers", "authorization,content-type")
        .exchange()
        .expectStatus()
        .isOk()
        .expectHeader()
        .valueEquals("Access-Control-Allow-Origin", "http://localhost:5173")
        .expectHeader()
        .value("Access-Control-Allow-Methods", value -> assertThat(value).contains("PUT"));
  }

  @Test
  void resolvesApiDocsTrainingRouteAndRegistersSwaggerEntry() {
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.get("/api-docs/training").build());

    Route matched =
        routeLocator
            .getRoutes()
            .filterWhen(route -> route.getPredicate().apply(exchange))
            .next()
            .block();

    assertThat(matched).isNotNull();
    assertThat(matched.getId()).isEqualTo("training-api-docs");
    assertThat(matched.getUri().toString()).isEqualTo("http://127.0.0.1:8089");

    // Confirm aggregated Swagger UI registers training-service
    boolean foundTrainingDocs = false;
    for (int i = 0; i < 20; i++) {
      String name = environment.getProperty("springdoc.swagger-ui.urls[" + i + "].name");
      String url = environment.getProperty("springdoc.swagger-ui.urls[" + i + "].url");
      if (name == null) {
        break;
      }
      if ("training-service".equals(name) && "/api-docs/training".equals(url)) {
        foundTrainingDocs = true;
        break;
      }
    }
    assertThat(foundTrainingDocs).isTrue();
  }

  @Test
  void gatewayStartupValidatorValidatesTrainingServiceRouteOnRailway() {
    RouteDefinition trainingRoute = new RouteDefinition();
    trainingRoute.setId("training-service");
    trainingRoute.setUri(URI.create("http://training-service.railway.internal:8080"));
    RouteDefinitionLocator okLocator = () -> Flux.just(trainingRoute);

    Environment railwayEnv =
        new MockEnvironment()
            .withProperty("RAILWAY_ENVIRONMENT", "production")
            .withProperty(
                "spring.security.oauth2.resourceserver.jwt.jwk-set-uri",
                "http://auth-service.railway.internal:8080/.well-known/jwks.json");

    assertThatCode(() -> new GatewayStartupValidator(okLocator, railwayEnv).validateRouteTargets())
        .doesNotThrowAnyException();

    RouteDefinition localhostTraining = new RouteDefinition();
    localhostTraining.setId("training-service");
    localhostTraining.setUri(URI.create("http://localhost:8089"));
    RouteDefinitionLocator badLocator = () -> Flux.just(localhostTraining);

    assertThatThrownBy(
            () -> new GatewayStartupValidator(badLocator, railwayEnv).validateRouteTargets())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("TRAINING_SERVICE_URL")
        .hasMessageContaining("http://training-service.railway.internal:8080");
  }
}
