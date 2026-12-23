package com.nutritrack.training;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.training.persistence.ExerciseRepository;
import com.nutritrack.training.persistence.ExerciseRepository.ExerciseRow;
import com.nutritrack.training.persistence.ExerciseRepository.MuscleRef;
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
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.internal.api-key=test-internal-key-0123456789"
    })
class TrainingServiceApplicationTest {

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  @Autowired private ExerciseRepository exerciseRepository;

  @MockitoBean private JwtDecoder jwtDecoder;

  @Test
  void flywayAppliesV1AndV2AndCatalogueSatisfiesContractInvariants() {
    Integer applied =
        jdbcClient
            .sql(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE version IN ('1','2') AND success = true")
            .query(Integer.class)
            .single();
    assertThat(applied).isEqualTo(2);

    // Contract test #12: every catalogue row uses known enums and its primary keys belong to its primary group.
    List<ExerciseRow> all = exerciseRepository.findAllIncludingInactive();
    assertThat(all).hasSize(37);
    for (ExerciseRow ex : all) {
      assertThat(ex.equipment()).isNotNull();
      assertThat(ex.loadMode()).isNotNull();
      assertThat(ex.primary().group()).isNotNull();
      assertThat(ex.primary().mapKeys()).isNotEmpty();
      assertThat(ex.primary().mapKeys()).doesNotContain("base");
      assertThat(ex.primary().group().mapKeys()).containsAll(ex.primary().mapKeys());

      for (MuscleRef sec : ex.secondary()) {
        assertThat(sec.group()).isNotNull();
        assertThat(sec.mapKeys()).isNotEmpty();
        assertThat(sec.mapKeys()).doesNotContain("base");
        assertThat(sec.group().mapKeys()).containsAll(sec.mapKeys());
      }
    }
  }

  @Test
  void exerciseFilteringSupportsRepeatOrAndCrossFilterAnd() throws Exception {
    Jwt jwt =
        Jwt.withTokenValue("tok-filter")
            .header("alg", "none")
            .subject("00000000-0000-0000-0000-000000000201")
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("tok-filter")).thenReturn(jwt);

    mockMvc
        .perform(
            get("/api/training/exercises")
                .header("Authorization", "Bearer tok-filter")
                .param("group", "CHEST")
                .param("equipment", "BARBELL")
                .param("q", "press"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value("bench-press"))
        .andExpect(jsonPath("$[1].id").value("incline-bench-press"));

    mockMvc
        .perform(
            get("/api/training/exercises")
                .header("Authorization", "Bearer tok-filter")
                .param("group", "GLUTES")
                .param("group", "CALVES"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(3));
  }

  @Test
  void plansWithoutTokenReturns401AndActuatorHealthPermitsAnonymous() throws Exception {
    mockMvc.perform(get("/api/training/plans")).andExpect(status().isUnauthorized());

    mockMvc
        .perform(get("/actuator/health"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("UP"));

    Jwt jwt =
        Jwt.withTokenValue("tok-empty")
            .header("alg", "none")
            .subject("00000000-0000-0000-0000-000000000202")
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("tok-empty")).thenReturn(jwt);

    mockMvc
        .perform(get("/api/training/plans").header("Authorization", "Bearer tok-empty"))
        .andExpect(status().isOk())
        .andExpect(content().json("[]"));
  }
}
