package com.nutritrack.training.config;

import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.database.postgresql.PostgreSQLConfigurationExtension;
import org.springframework.boot.flyway.autoconfigure.FlywayConfigurationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Flyway runs with a session-level lock instead of a transaction-level one, matching health-service.
 */
@Configuration(proxyBeanMethods = false)
public class FlywayConfig {

  @Bean
  FlywayConfigurationCustomizer postgresSessionLock() {
    return (FluentConfiguration configuration) ->
        configuration
            .getPluginRegister()
            .getPlugin(PostgreSQLConfigurationExtension.class)
            .setTransactionalLock(false);
  }
}
