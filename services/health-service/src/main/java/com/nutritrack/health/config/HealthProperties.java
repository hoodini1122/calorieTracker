package com.nutritrack.health.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("nutritrack.health")
public record HealthProperties(Sync sync, Retention retention) {

  public record Sync(int maxItemsPerBatch, int maxSamplesPerBatch, Duration maxFutureSkew) {}

  public record Retention(Duration heartRateSamples, String cron) {}
}
