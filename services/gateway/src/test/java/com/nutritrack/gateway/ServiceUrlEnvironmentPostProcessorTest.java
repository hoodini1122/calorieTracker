package com.nutritrack.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import com.nutritrack.gateway.config.ServiceUrlEnvironmentPostProcessor;
import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.mock.env.MockPropertySource;

class ServiceUrlEnvironmentPostProcessorTest {

  @Test
  void normalizesBarePrivateDomainBeforeRoutesLoad() {
    MockPropertySource source = new MockPropertySource();
    source.setProperty("DIARY_SERVICE_URL", "diary-service.railway.internal:8080");
    source.setProperty("HEALTH_SERVICE_URL", "health-service.railway.internal:8080");
    source.setProperty("TRAINING_SERVICE_URL", "training-service.railway.internal:8080");
    source.setProperty(
        "JWKS_URI", "http://auth.railway.internal:8080/.well-known/jwks.json=");
    StandardEnvironment environment = new StandardEnvironment();
    environment.getPropertySources().addLast(source);

    new ServiceUrlEnvironmentPostProcessor()
        .postProcessEnvironment(environment, new SpringApplication());

    assertThat(environment.getProperty("DIARY_SERVICE_URL"))
        .isEqualTo("http://diary-service.railway.internal:8080");
    assertThat(environment.getProperty("HEALTH_SERVICE_URL"))
        .isEqualTo("http://health-service.railway.internal:8080");
    assertThat(environment.getProperty("TRAINING_SERVICE_URL"))
        .isEqualTo("http://training-service.railway.internal:8080");
    assertThat(environment.getProperty("JWKS_URI"))
        .isEqualTo("http://auth.railway.internal:8080/.well-known/jwks.json");
  }
}
