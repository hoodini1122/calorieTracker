package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.flywaydb.database.postgresql.PostgreSQLConfigurationExtension;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Applies the real migration chain to a database that already holds data from before V4: rows
 * written by V2 (no captured_at column) must be backfilled, leaving no NULLs.
 */
class HealthM3MigrationTest {

  private static PostgreSQLContainer postgres;

  @BeforeAll
  static void startPostgres() {
    postgres = new PostgreSQLContainer(DockerImageName.parse("postgres:16-alpine"));
    postgres.start();
  }

  @AfterAll
  static void stopPostgres() {
    postgres.stop();
  }

  private static Flyway flyway(String target) {
    FluentConfiguration configuration =
        Flyway.configure()
            .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
            .locations("classpath:db/migration");
    // Same session-lock setting as the application (FlywayConfig).
    configuration
        .getPluginRegister()
        .getPlugin(PostgreSQLConfigurationExtension.class)
        .setTransactionalLock(false);
    if (target != null) {
      configuration.target(target);
    }
    return configuration.load();
  }

  @Test
  void backfillLeavesNoNullCapturedAtForRowsWrittenBeforeV4() throws Exception {
    flyway("2").migrate();

    try (Connection con =
            DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Statement st = con.createStatement()) {
      st.executeUpdate(
          """
          INSERT INTO hc_device_daily_total (user_id, metric, local_date, value_sum, updated_at)
          VALUES ('00000000-0000-0000-0000-000000000901', 'STEPS', DATE '2026-01-01', 1000,
                  TIMESTAMPTZ '2026-01-02 08:00:00+00'),
                 ('00000000-0000-0000-0000-000000000901', 'STEPS', DATE '2026-01-02', 2000,
                  TIMESTAMPTZ '2026-01-03 08:00:00+00')
          """);
    }

    flyway(null).migrate();

    try (Connection con =
            DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        Statement st = con.createStatement()) {
      try (ResultSet rs =
          st.executeQuery(
              "SELECT COUNT(*) FROM hc_device_daily_total WHERE captured_at IS NULL")) {
        rs.next();
        assertThat(rs.getInt(1)).as("rows with NULL captured_at").isZero();
      }
      try (ResultSet rs =
          st.executeQuery(
              """
              SELECT COUNT(*) FROM hc_device_daily_total
              WHERE captured_at = updated_at
              """)) {
        rs.next();
        assertThat(rs.getInt(1)).as("backfilled from updated_at").isEqualTo(2);
      }
      try (ResultSet rs =
          st.executeQuery(
              """
              SELECT is_nullable FROM information_schema.columns
              WHERE table_name = 'hc_device_daily_total' AND column_name = 'captured_at'
              """)) {
        rs.next();
        assertThat(rs.getString(1)).isEqualTo("NO");
      }
    }
  }
}
