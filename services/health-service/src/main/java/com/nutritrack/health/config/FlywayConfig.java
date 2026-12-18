package com.nutritrack.health.config;

import org.flywaydb.database.postgresql.PostgreSQLConfigurationExtension;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.springframework.boot.flyway.autoconfigure.FlywayConfigurationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Flyway runs with a session-level lock instead of a transaction-level one. The transaction lock
 * holds an open transaction (and its snapshot) on the migration connection while a
 * non-transactional migration runs, so {@code CREATE INDEX CONCURRENTLY} waits on that snapshot
 * forever. A session lock keeps no transaction open.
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
