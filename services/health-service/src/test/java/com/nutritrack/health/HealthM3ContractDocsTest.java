package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * The contract a client needs without reading server code: the validation messages say what to send, and the
 * OpenAPI document names the metrics, units and sleep stage codes.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthM3ContractDocsTest {

  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-000000000901");

  @Autowired private MockMvc mockMvc;

  @MockitoBean private JwtDecoder jwtDecoder;

  @BeforeEach
  void stubToken() {
    Jwt jwt =
        Jwt.withTokenValue("token-a")
            .header("alg", "none")
            .subject(USER_A.toString())
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("token-a")).thenReturn(jwt);
  }

  @Test
  void aMissingTotalsReadAtSaysWhereWhyAndInWhatFormat() throws Exception {
    MvcResult result =
        mockMvc
            .perform(
                post("/api/health/sync/STEPS")
                    .header("Authorization", "Bearer token-a")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"zone\":\"UTC\",\"upserts\":[],\"dailyTotals\":[{\"date\":\"2026-12-16\",\"value\":1}]}"))
            .andExpect(status().isBadRequest())
            .andReturn();

    String body = result.getResponse().getContentAsString();
    assertThat(body).contains("totalsReadAt is required");
    assertThat(body).as("the condition").contains("dailyTotals is not empty");
    assertThat(body).as("the format").contains("ISO-8601").contains("2026-12-18T19:02:00Z");
  }

  @Test
  void theOpenApiDocumentNamesMetricsUnitsAndStageCodes() throws Exception {
    MvcResult result =
        mockMvc
            .perform(get("/v3/api-docs").header("Authorization", "Bearer token-a"))
            .andExpect(status().isOk())
            .andReturn();

    String docs = result.getResponse().getContentAsString();
    assertThat(docs).contains("DISTANCE -> DISTANCE_M (metres)");
    assertThat(docs).contains("ACTIVE_CALORIES -> ACTIVE_KCAL (kcal)");
    assertThat(docs).contains("HEART_RATE -> HR (bpm)");
    assertThat(docs).contains("1 awake, 4 light, 5 deep, 6 REM");
    assertThat(docs).contains("3 out of bed (stored, not counted)");
  }
}
