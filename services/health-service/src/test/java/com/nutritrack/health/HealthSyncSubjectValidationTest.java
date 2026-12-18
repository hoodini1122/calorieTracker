package com.nutritrack.health;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.nutritrack.health.service.SyncService;
import com.nutritrack.health.web.ApiExceptionHandler;
import com.nutritrack.health.web.HealthSyncController;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {"spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused"})
class HealthSyncSubjectValidationTest {

  @Autowired private MockMvc mockMvc;

  @MockitoBean private JwtDecoder jwtDecoder;

  @Test
  void nullJwtSubjectReturns400() throws Exception {
    Jwt jwt =
        Jwt.withTokenValue("no-sub-token")
            .header("alg", "none")
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("no-sub-token")).thenReturn(jwt);

    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer no-sub-token"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());
  }

  @Test
  void nonUuidJwtSubjectReturns400() throws Exception {
    Jwt jwt =
        Jwt.withTokenValue("bad-sub-token")
            .header("alg", "none")
            .subject("not-a-uuid")
            .claim("roles", List.of("USER"))
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .build();
    when(jwtDecoder.decode("bad-sub-token")).thenReturn(jwt);

    mockMvc
        .perform(get("/api/health/sync/status").header("Authorization", "Bearer bad-sub-token"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").exists());
  }

  @Test
  void nullJwtPrincipalReturns400() throws Exception {
    MockMvc standalone =
        MockMvcBuilders.standaloneSetup(new HealthSyncController(mock(SyncService.class)))
            .setControllerAdvice(new ApiExceptionHandler())
            .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
            .build();

    standalone
        .perform(get("/api/health/sync/status"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").value("Missing JWT subject"));
  }
}
