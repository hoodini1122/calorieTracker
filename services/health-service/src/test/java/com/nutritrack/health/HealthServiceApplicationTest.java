package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthServiceApplicationTest {

  @Autowired private MockMvc mockMvc;

  @Autowired private JdbcClient jdbcClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @Test
  void contextStartsFlywayAppliesV1AndHcRecordHasUniqueUserAndRecordId() {
    Integer applied =
        jdbcClient
            .sql("SELECT COUNT(*) FROM flyway_schema_history WHERE version = '1' AND success = true")
            .query(Integer.class)
            .single();
    assertThat(applied).isEqualTo(1);

    List<String> uniqueColumns =
        jdbcClient
            .sql(
                """
                SELECT kcu.column_name
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                WHERE tc.table_name = 'hc_record'
                  AND tc.constraint_type = 'UNIQUE'
                ORDER BY kcu.ordinal_position
                """)
            .query(String.class)
            .list();
    assertThat(uniqueColumns).containsExactly("user_id", "hc_record_id");
  }

  @Test
  void syncStatusWithoutTokenReturns401() throws Exception {
    mockMvc.perform(get("/api/health/sync/status")).andExpect(status().isUnauthorized());
  }

  @Test
  void syncStatusWithMockedJwtForNewUserReturnsEmptyArray() throws Exception {
    Jwt jwt =
        Jwt.withTokenValue("new-user-token")
            .header("alg", "none")
            .subject("00000000-0000-0000-0000-000000000201")
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("new-user-token")).thenReturn(jwt);

    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer new-user-token"))
        .andExpect(status().isOk())
        .andExpect(content().json("[]"));
  }

  @Test
  void actuatorHealthPermitsAnonymousAccess() throws Exception {
    mockMvc
        .perform(get("/actuator/health"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("UP"));
  }
}
