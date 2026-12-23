package com.nutritrack.training;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * Covers required contract tests #1-#11 from docs/design/training-service-contract.md section 8.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(PostgresTestContainerConfig.class)
@TestPropertySource(
    properties = {
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.internal.api-key=test-internal-key-0123456789"
    })
class TrainingContractIntegrationTest {

  private static final String INTERNAL_KEY = "test-internal-key-0123456789";
  private static final UUID USER_A = UUID.fromString("00000000-0000-0000-0000-00000000a001");
  private static final UUID USER_B = UUID.fromString("00000000-0000-0000-0000-00000000b002");
  private static final String TOKEN_A = "token-user-a";
  private static final String TOKEN_B = "token-user-b";

  @Autowired private MockMvc mockMvc;
  @Autowired private JdbcClient jdbcClient;
  @MockitoBean private JwtDecoder jwtDecoder;

  private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();

  @BeforeEach
  void setup() {
    jdbcClient.sql("DELETE FROM workout_session").update();
    jdbcClient.sql("DELETE FROM training_plan").update();

    when(jwtDecoder.decode(TOKEN_A)).thenReturn(jwtFor(TOKEN_A, USER_A));
    when(jwtDecoder.decode(TOKEN_B)).thenReturn(jwtFor(TOKEN_B, USER_B));
  }

  private Jwt jwtFor(String value, UUID userId) {
    return Jwt.withTokenValue(value)
        .header("alg", "none")
        .subject(userId.toString())
        .claim("roles", List.of("USER"))
        .issuedAt(Instant.now())
        .expiresAt(Instant.now().plusSeconds(3600))
        .build();
  }

  private Map<String, Object> buildSamplePlan(UUID planId, UUID saveId) {
    List<Map<String, Object>> workouts =
        List.of(
            workout(
                1,
                "Legs",
                List.of(
                    planEx("barbell-squat", 3, 8, 120, 80),
                    planEx("leg-press", 3, 10, 120, 120),
                    planEx("romanian-deadlift", 3, 8, 120, 70),
                    planEx("hip-thrust", 3, 10, 90, 90))),
            workout(
                2,
                "Push day",
                List.of(
                    planEx("bench-press", 3, 8, 90, 60),
                    planEx("incline-dumbbell-press", 3, 10, 90, 18),
                    planEx("shoulder-press", 3, 10, 90, 14),
                    planEx("lateral-raise", 3, 12, 60, 6),
                    planEx("triceps-pushdown", 3, 12, 60, 20))),
            workout(
                4,
                "Pull day",
                List.of(
                    planEx("dumbbell-row", 3, 10, 90, 20),
                    planEx("lat-pulldown", 3, 10, 90, 50),
                    planEx("seated-cable-row", 3, 10, 90, 45),
                    planEx("biceps-curl", 3, 12, 60, 10),
                    planEx("hammer-curl", 3, 12, 60, 10))),
            workout(
                6,
                "Full body",
                List.of(
                    planEx("push-up", 3, 12, 60, 0),
                    planEx("overhead-press", 3, 8, 90, 40),
                    planEx("leg-extension", 3, 12, 60, 40),
                    planEx("leg-curl", 3, 12, 60, 35),
                    planEx("pull-up", 3, 8, 90, 0),
                    planEx("cable-crunch", 3, 12, 60, 30))));
    Map<String, Object> plan = new LinkedHashMap<>();
    plan.put("id", planId);
    plan.put("name", "Strength split");
    plan.put("startDate", "2026-12-07");
    plan.put("durationWeeks", 6);
    plan.put("saveId", saveId);
    plan.put("workouts", workouts);
    return plan;
  }

  private Map<String, Object> workout(int day, String name, List<Map<String, Object>> exercises) {
    Map<String, Object> w = new LinkedHashMap<>();
    w.put("id", UUID.randomUUID());
    w.put("dayOfWeek", day);
    w.put("name", name);
    w.put("exercises", new ArrayList<>(exercises));
    return w;
  }

  private Map<String, Object> planEx(
      String exerciseId, int sets, int reps, int restSec, Number targetKg) {
    Map<String, Object> e = new LinkedHashMap<>();
    e.put("id", UUID.randomUUID());
    e.put("exerciseId", exerciseId);
    e.put("sets", sets);
    e.put("reps", reps);
    e.put("restSec", restSec);
    e.put("targetKg", targetKg);
    return e;
  }

  private JsonNode createPlan(String token, Map<String, Object> plan) throws Exception {
    MvcResult res =
        mockMvc
            .perform(
                post("/api/training/plans")
                    .header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(mapper.writeValueAsString(plan)))
            .andExpect(status().isCreated())
            .andReturn();
    return mapper.readTree(res.getResponse().getContentAsString());
  }

  @Test
  void tests1to3_samplePlanIdempotencySwapAndStaleVersion() throws Exception {
    UUID planId = UUID.randomUUID();
    UUID saveId = UUID.randomUUID();
    Map<String, Object> plan = buildSamplePlan(planId, saveId);

    // #1 create and verify sample plan totals (section 7)
    JsonNode created = createPlan(TOKEN_A, plan);
    assertThat(created.get("active").asBoolean()).isTrue();
    assertThat(created.get("version").asInt()).isEqualTo(1);
    assertThat(created.get("summary").get("daysPerWeek").asInt()).isEqualTo(4);
    assertThat(created.get("summary").get("exerciseCount").asInt()).isEqualTo(20);
    assertThat(created.get("summary").get("setCount").asInt()).isEqualTo(60);
    assertThat(created.get("summary").get("endDate").asText()).isEqualTo("2027-01-17");

    // Push day estimated minutes = 45
    assertThat(created.get("workouts").get(1).get("estimatedMin").asInt()).isEqualTo(45);

    // Verify exact group breakdown order
    JsonNode groups = created.get("summary").get("plannedSetsByGroup");
    assertThat(groups.get(0).get("group").asText()).isEqualTo("BACK");
    assertThat(groups.get(0).get("sets").asInt()).isEqualTo(12);
    assertThat(groups.get(1).get("group").asText()).isEqualTo("CHEST");
    assertThat(groups.get(1).get("sets").asInt()).isEqualTo(9);
    assertThat(groups.get(2).get("group").asText()).isEqualTo("SHOULDERS");
    assertThat(groups.get(2).get("sets").asInt()).isEqualTo(9);
    assertThat(groups.get(3).get("group").asText()).isEqualTo("QUADS");
    assertThat(groups.get(3).get("sets").asInt()).isEqualTo(9);
    assertThat(groups.get(4).get("group").asText()).isEqualTo("BICEPS");
    assertThat(groups.get(4).get("sets").asInt()).isEqualTo(6);
    assertThat(groups.get(5).get("group").asText()).isEqualTo("HAMSTRINGS");
    assertThat(groups.get(5).get("sets").asInt()).isEqualTo(6);
    assertThat(groups.get(6).get("group").asText()).isEqualTo("TRICEPS");
    assertThat(groups.get(6).get("sets").asInt()).isEqualTo(3);
    assertThat(groups.get(7).get("group").asText()).isEqualTo("CORE");
    assertThat(groups.get(7).get("sets").asInt()).isEqualTo(3);
    assertThat(groups.get(8).get("group").asText()).isEqualTo("GLUTES");
    assertThat(groups.get(8).get("sets").asInt()).isEqualTo(3);

    // #2 POST /plans twice returns 200 with same stored plan
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(plan)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.version").value(1));

    // #3 Swap days of Legs (1) and Push day (2), and swap first two exercises in Push day
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> workouts = (List<Map<String, Object>>) plan.get("workouts");
    workouts.get(0).put("dayOfWeek", 2);
    workouts.get(1).put("dayOfWeek", 1);
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> pushExercises =
        (List<Map<String, Object>>) workouts.get(1).get("exercises");
    Map<String, Object> first = pushExercises.get(0);
    pushExercises.set(0, pushExercises.get(1));
    pushExercises.set(1, first);

    UUID updateSaveId = UUID.randomUUID();
    plan.put("saveId", updateSaveId);
    plan.put("version", 1);

    mockMvc
        .perform(
            put("/api/training/plans/" + planId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(plan)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.version").value(2))
        .andExpect(jsonPath("$.workouts[0].name").value("Push day"))
        .andExpect(jsonPath("$.workouts[0].exercises[0].exerciseId").value("incline-dumbbell-press"))
        .andExpect(jsonPath("$.workouts[1].name").value("Legs"));

    // #2 PUT retry with same saveId returns 200 and does NOT increment version
    mockMvc
        .perform(
            put("/api/training/plans/" + planId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(plan)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.version").value(2));

    // #2 PUT with new saveId and stale version returns 409 STALE_VERSION
    plan.put("saveId", UUID.randomUUID());
    plan.put("version", 1);
    mockMvc
        .perform(
            put("/api/training/plans/" + planId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(plan)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("STALE_VERSION"));
  }

  @Test
  void tests4to9_sessionLifecycleFixtureVolumeBestsConcurrencyCoverageAndRestore()
      throws Exception {
    UUID planId = UUID.randomUUID();
    JsonNode plan = createPlan(TOKEN_A, buildSamplePlan(planId, UUID.randomUUID()));
    UUID pushWorkoutId = UUID.fromString(plan.get("workouts").get(1).get("id").asText());

    // Session 1: earlier Push day with 57.5 kg bench, equal weights elsewhere (starting point, not a best)
    UUID s1Id = UUID.randomUUID();
    Instant s1Start = Instant.parse("2026-12-15T08:00:00Z");
    JsonNode s1 = startSession(TOKEN_A, s1Id, pushWorkoutId, s1Start, "2026-12-15");
    List<Map<String, Object>> s1Exercises =
        copyExercisesWithWeights(
            s1,
            Map.of(
                "bench-press", new BigDecimal("57.5"),
                "incline-dumbbell-press", new BigDecimal("18"),
                "shoulder-press", new BigDecimal("14"),
                "lateral-raise", new BigDecimal("6"),
                "triceps-pushdown", new BigDecimal("20")),
            s1Start);
    JsonNode s1Finished = finishSession(TOKEN_A, s1Id, 2, s1Start.plusSeconds(2600), s1Exercises);
    assertThat(s1Finished.get("summary").get("personalBests")).isEmpty();

    // #4 Start fixture session (Session 2), test save/retry/stale/undo/recomplete
    UUID s2Id = UUID.randomUUID();
    Instant s2Start = Instant.parse("2026-12-22T08:00:00Z");
    JsonNode s2 = startSession(TOKEN_A, s2Id, pushWorkoutId, s2Start, "2026-12-22");
    assertThat(s2.get("revision").asInt()).isEqualTo(1);

    // #7 Second active session gives 409 ACTIVE_SESSION_EXISTS
    mockMvc
        .perform(
            post("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "id", UUID.randomUUID(),
                            "planWorkoutId", pushWorkoutId,
                            "startedAt", s2Start.plusSeconds(60),
                            "localDate", "2026-12-22"))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ACTIVE_SESSION_EXISTS"))
        .andExpect(jsonPath("$.activeSessionId").value(s2Id.toString()));

    List<Map<String, Object>> s2Exercises =
        copyExercisesWithWeights(
            s2,
            Map.of(
                "bench-press", new BigDecimal("60"),
                "incline-dumbbell-press", new BigDecimal("18"),
                "shoulder-press", new BigDecimal("14"),
                "lateral-raise", new BigDecimal("6"),
                "triceps-pushdown", new BigDecimal("20")),
            s2Start);

    // Save at revision 2
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 2, "exercises", s2Exercises))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(2));

    // Retry same revision 2 -> 200 no change
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 2, "exercises", s2Exercises))))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.revision").value(2));

    // Old revision 1 -> 409 STALE_REVISION
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 1, "exercises", s2Exercises))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("STALE_REVISION"))
        .andExpect(jsonPath("$.session.revision").value(2));

    // Undo third bench set, save rev 3, then re-complete, save rev 4
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> benchSets =
        (List<Map<String, Object>>) s2Exercises.getFirst().get("sets");
    Object savedCompletedAt = benchSets.get(2).get("completedAt");
    benchSets.get(2).put("completedAt", null);
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 3, "exercises", s2Exercises))))
        .andExpect(status().isOk());

    // #8 While in progress, coverage for week 2026-12-21 keeps planned 60 and completed 0
    mockMvc
        .perform(
            get("/api/training/coverage")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("weekStart", "2026-12-21"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.plannedTotal").value(60))
        .andExpect(jsonPath("$.completedTotal").value(0));

    benchSets.get(2).put("completedAt", savedCompletedAt);
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 4, "exercises", s2Exercises))))
        .andExpect(status().isOk());

    // #5 & #6 Finish concurrently twice: one session, same summary (15 sets, 4512 kg, 2652 s, bench 57.5 -> 60)
    String finishBody =
        mapper.writeValueAsString(
            Map.of(
                "revision", 5,
                "finishedAt", s2Start.plusSeconds(2652),
                "exercises", s2Exercises));

    ExecutorService pool = Executors.newFixedThreadPool(2);
    CountDownLatch gate = new CountDownLatch(1);
    Future<MvcResult> f1 =
        pool.submit(
            () -> {
              gate.await();
              return mockMvc
                  .perform(
                      post("/api/training/sessions/" + s2Id + "/finish")
                          .header("Authorization", "Bearer " + TOKEN_A)
                          .contentType(MediaType.APPLICATION_JSON)
                          .content(finishBody))
                  .andReturn();
            });
    Future<MvcResult> f2 =
        pool.submit(
            () -> {
              gate.await();
              return mockMvc
                  .perform(
                      post("/api/training/sessions/" + s2Id + "/finish")
                          .header("Authorization", "Bearer " + TOKEN_A)
                          .contentType(MediaType.APPLICATION_JSON)
                          .content(finishBody))
                  .andReturn();
            });
    gate.countDown();
    MvcResult r1 = f1.get();
    MvcResult r2 = f2.get();
    pool.shutdown();

    assertThat(r1.getResponse().getStatus()).isEqualTo(200);
    assertThat(r2.getResponse().getStatus()).isEqualTo(200);
    JsonNode finished1 = mapper.readTree(r1.getResponse().getContentAsString());
    JsonNode finished2 = mapper.readTree(r2.getResponse().getContentAsString());
    assertThat(finished1.get("summary")).isEqualTo(finished2.get("summary"));

    JsonNode summary = finished1.get("summary");
    assertThat(summary.get("completedSets").asInt()).isEqualTo(15);
    assertThat(summary.get("plannedSets").asInt()).isEqualTo(15);
    assertThat(summary.get("volumeKg").decimalValue()).isEqualByComparingTo("4512");
    assertThat(summary.get("durationSec").asLong()).isEqualTo(2652L);
    assertThat(summary.get("personalBests")).hasSize(1);
    JsonNode pb = summary.get("personalBests").get(0);
    assertThat(pb.get("exerciseId").asText()).isEqualTo("bench-press");
    assertThat(pb.get("previousKg").decimalValue()).isEqualByComparingTo("57.5");
    assertThat(pb.get("kg").decimalValue()).isEqualByComparingTo("60");

    // #6 Save after finish gives 409 SESSION_CLOSED
    mockMvc
        .perform(
            put("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 6, "exercises", s2Exercises))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SESSION_CLOSED"));

    // #8 Coverage now shows planned 60, completed 15
    mockMvc
        .perform(
            get("/api/training/coverage")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("weekStart", "2026-12-21"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.plannedTotal").value(60))
        .andExpect(jsonPath("$.completedTotal").value(15));

    // Exercise history shows bench subtotal 1440 kg, changeKg +2.5, best = session 2
    mockMvc
        .perform(
            get("/api/training/exercises/bench-press/history")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("from", "2026-12-01")
                .param("to", "2026-12-31"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.best.kg").value(60))
        .andExpect(jsonPath("$.best.sessionId").value(s2Id.toString()))
        .andExpect(jsonPath("$.changeKg").value(2.5))
        .andExpect(jsonPath("$.sessions[0].volumeKg").value(1440))
        .andExpect(jsonPath("$.sessions[0].best").value(true));

    // Weeks summary: 1 / 4 planned workouts completed in week 2026-12-21
    mockMvc
        .perform(
            get("/api/training/weeks")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("to", "2026-12-22")
                .param("count", "2"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[1].weekStart").value("2026-12-21"))
        .andExpect(jsonPath("$[1].completedWorkouts").value(1))
        .andExpect(jsonPath("$[1].completedPlannedWorkouts").value(1))
        .andExpect(jsonPath("$[1].plannedWorkouts").value(4))
        .andExpect(jsonPath("$[1].volumeKg").value(4512));

    // #9 Deleting session 2 restores earlier best (57.5 kg from session 1)
    mockMvc
        .perform(
            delete("/api/training/sessions/" + s2Id)
                .header("Authorization", "Bearer " + TOKEN_A))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(
            get("/api/training/exercises/bench-press/history")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("from", "2026-12-01")
                .param("to", "2026-12-31"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.best.kg").value(57.5))
        .andExpect(jsonPath("$.best.sessionId").value(s1Id.toString()));
  }

  @Test
  void test10_secondUserGets404Or409IncludingChildIds() throws Exception {
    UUID planAId = UUID.randomUUID();
    Map<String, Object> planA = buildSamplePlan(planAId, UUID.randomUUID());
    JsonNode createdPlan = createPlan(TOKEN_A, planA);
    UUID workoutAId = UUID.fromString(createdPlan.get("workouts").get(0).get("id").asText());
    UUID planExAId =
        UUID.fromString(createdPlan.get("workouts").get(0).get("exercises").get(0).get("id").asText());

    // Plan GET/PUT/activate/DELETE as user B -> 404
    mockMvc
        .perform(get("/api/training/plans/" + planAId).header("Authorization", "Bearer " + TOKEN_B))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            put("/api/training/plans/" + planAId)
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(planA)))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            post("/api/training/plans/" + planAId + "/activate")
                .header("Authorization", "Bearer " + TOKEN_B))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            delete("/api/training/plans/" + planAId).header("Authorization", "Bearer " + TOKEN_B))
        .andExpect(status().isNotFound());

    // Reusing plan id as user B -> 409 ID_CONFLICT
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(planA)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ID_CONFLICT"));

    // Reusing child workout/exercise ids inside user B's new plan -> 409 ID_CONFLICT
    Map<String, Object> planBWithWorkoutA =
        Map.of(
            "id", UUID.randomUUID(),
            "name", "Steal workout",
            "startDate", "2026-12-07",
            "durationWeeks", 4,
            "saveId", UUID.randomUUID(),
            "workouts", List.of(Map.of("id", workoutAId, "dayOfWeek", 1, "name", "X", "exercises", List.of())));
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(planBWithWorkoutA)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ID_CONFLICT"));

    Map<String, Object> planBWithExA =
        Map.of(
            "id", UUID.randomUUID(),
            "name", "Steal ex",
            "startDate", "2026-12-07",
            "durationWeeks", 4,
            "saveId", UUID.randomUUID(),
            "workouts",
            List.of(
                Map.of(
                    "id", UUID.randomUUID(),
                    "dayOfWeek", 1,
                    "name", "X",
                    "exercises",
                    List.of(
                        Map.of(
                            "id", planExAId,
                            "exerciseId", "bench-press",
                            "sets", 3,
                            "reps", 8,
                            "restSec", 90)))));
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(planBWithExA)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ID_CONFLICT"));

    // Session owned by user A
    UUID sAId = UUID.randomUUID();
    JsonNode sA =
        startSession(TOKEN_A, sAId, workoutAId, Instant.parse("2026-12-22T09:00:00Z"), "2026-12-22");
    UUID seAId = UUID.fromString(sA.get("exercises").get(0).get("id").asText());
    UUID setAId = UUID.fromString(sA.get("exercises").get(0).get("sets").get(0).get("id").asText());

    // Starting session with user A's workout as user B -> 404
    mockMvc
        .perform(
            post("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "id", UUID.randomUUID(),
                            "planWorkoutId", workoutAId,
                            "startedAt", "2026-12-22T10:00:00Z",
                            "localDate", "2026-12-22"))))
        .andExpect(status().isNotFound());

    // Session GET/PUT/finish/DELETE as user B -> 404
    mockMvc
        .perform(get("/api/training/sessions/" + sAId).header("Authorization", "Bearer " + TOKEN_B))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            put("/api/training/sessions/" + sAId)
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of("revision", 2, "exercises", List.of()))))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            post("/api/training/sessions/" + sAId + "/finish")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of("revision", 2, "finishedAt", "2026-12-22T10:00:00Z"))))
        .andExpect(status().isNotFound());
    mockMvc
        .perform(
            delete("/api/training/sessions/" + sAId).header("Authorization", "Bearer " + TOKEN_B))
        .andExpect(status().isNotFound());

    // Reusing session child IDs inside user B's own session -> 409 ID_CONFLICT
    UUID sBId = UUID.randomUUID();
    mockMvc
        .perform(
            post("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "id", sBId,
                            "name", "Free workout",
                            "startedAt", "2026-12-22T10:00:00Z",
                            "localDate", "2026-12-22"))))
        .andExpect(status().isCreated());

    mockMvc
        .perform(
            put("/api/training/sessions/" + sBId)
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "revision", 2,
                            "exercises",
                            List.of(
                                Map.of(
                                    "id", seAId,
                                    "exerciseId", "bench-press",
                                    "sets", List.of()))))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ID_CONFLICT"));

    mockMvc
        .perform(
            put("/api/training/sessions/" + sBId)
                .header("Authorization", "Bearer " + TOKEN_B)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "revision", 2,
                            "exercises",
                            List.of(
                                Map.of(
                                    "id", UUID.randomUUID(),
                                    "exerciseId", "bench-press",
                                    "sets", List.of(Map.of("id", setAId, "kg", 50, "reps", 8))))))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ID_CONFLICT"));
  }

  @Test
  void test11_internalDeleteRequiresKeyRemovesOnlyUserAndIsIdempotent() throws Exception {
    UUID planAId = UUID.randomUUID();
    JsonNode planA = createPlan(TOKEN_A, buildSamplePlan(planAId, UUID.randomUUID()));
    UUID workoutAId = UUID.fromString(planA.get("workouts").get(0).get("id").asText());
    startSession(TOKEN_A, UUID.randomUUID(), workoutAId, Instant.parse("2026-12-22T09:00:00Z"), "2026-12-22");

    createPlan(TOKEN_B, buildSamplePlan(UUID.randomUUID(), UUID.randomUUID()));

    // Missing or wrong key -> 401
    mockMvc
        .perform(delete("/internal/users/" + USER_A + "/data"))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(
            delete("/internal/users/" + USER_A + "/data").header("X-Internal-Api-Key", "wrong"))
        .andExpect(status().isUnauthorized());

    // Valid key wipes user A only, repeated call is 204
    mockMvc
        .perform(
            delete("/internal/users/" + USER_A + "/data")
                .header("X-Internal-Api-Key", INTERNAL_KEY))
        .andExpect(status().isNoContent());
    mockMvc
        .perform(
            delete("/internal/users/" + USER_A + "/data")
                .header("X-Internal-Api-Key", INTERNAL_KEY))
        .andExpect(status().isNoContent());

    assertThat(
            jdbcClient
                .sql("SELECT COUNT(*) FROM training_plan WHERE user_id = :u")
                .param("u", USER_A)
                .query(Long.class)
                .single())
        .isZero();
    assertThat(
            jdbcClient
                .sql("SELECT COUNT(*) FROM workout_session WHERE user_id = :u")
                .param("u", USER_A)
                .query(Long.class)
                .single())
        .isZero();
    assertThat(
            jdbcClient
                .sql("SELECT COUNT(*) FROM training_plan WHERE user_id = :u")
                .param("u", USER_B)
                .query(Long.class)
                .single())
        .isEqualTo(1);
  }

  @Test
  void t14_reviewFollowUpValidationsLifecycleAndPagination() throws Exception {
    // 1. Malformed `before` cursor with 3 parts but invalid date/instant -> 400 (not 500)
    String badDateCursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                ("not-a-date|2026-12-22T08:00:00Z|" + UUID.randomUUID())
                    .getBytes(StandardCharsets.UTF_8));
    String badInstantCursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString(
                ("2026-12-22|not-an-instant|" + UUID.randomUUID())
                    .getBytes(StandardCharsets.UTF_8));
    mockMvc
        .perform(
            get("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("before", badDateCursor))
        .andExpect(status().isBadRequest());
    mockMvc
        .perform(
            get("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_A)
                .param("before", badInstantCursor))
        .andExpect(status().isBadRequest());

    // 2. Null elements in plan workouts / exercises -> 400 (not 500)
    String nullWorkoutJson =
        """
        {"id":"%s","name":"Bad","startDate":"2026-12-07","durationWeeks":4,"saveId":"%s","workouts":[null]}
        """
            .formatted(UUID.randomUUID(), UUID.randomUUID());
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(nullWorkoutJson))
        .andExpect(status().isBadRequest());

    String nullPlanExJson =
        """
        {"id":"%s","name":"Bad","startDate":"2026-12-07","durationWeeks":4,"saveId":"%s",
         "workouts":[{"id":"%s","dayOfWeek":1,"name":"W","exercises":[null]}]}
        """
            .formatted(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    mockMvc
        .perform(
            post("/api/training/plans")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(nullPlanExJson))
        .andExpect(status().isBadRequest());

    // Create plan 1 (auto-active) with an empty workout and a Push workout
    UUID plan1Id = UUID.randomUUID();
    UUID emptyWorkoutId = UUID.randomUUID();
    UUID pushWorkoutId = UUID.randomUUID();
    Map<String, Object> plan1 = new LinkedHashMap<>();
    plan1.put("id", plan1Id);
    plan1.put("name", "Plan 1");
    plan1.put("startDate", "2026-12-07");
    plan1.put("durationWeeks", 4);
    plan1.put("saveId", UUID.randomUUID());
    plan1.put(
        "workouts",
        List.of(
            Map.of(
                "id", emptyWorkoutId,
                "dayOfWeek", 1,
                "name", "Empty draft",
                "exercises", List.of()),
            Map.of(
                "id", pushWorkoutId,
                "dayOfWeek", 2,
                "name", "Push",
                "exercises", List.of(planEx("bench-press", 2, 8, 90, 50)))));
    JsonNode createdP1 = createPlan(TOKEN_A, plan1);
    assertThat(createdP1.get("active").asBoolean()).isTrue();

    // Activate moves active flag between two plans of one user
    UUID plan2Id = UUID.randomUUID();
    JsonNode createdP2 = createPlan(TOKEN_A, buildSamplePlan(plan2Id, UUID.randomUUID()));
    assertThat(createdP2.get("active").asBoolean()).isFalse();

    mockMvc
        .perform(
            post("/api/training/plans/" + plan2Id + "/activate")
                .header("Authorization", "Bearer " + TOKEN_A))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.active").value(true));
    mockMvc
        .perform(get("/api/training/plans/" + plan1Id).header("Authorization", "Bearer " + TOKEN_A))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.active").value(false));

    // EMPTY_WORKOUT
    mockMvc
        .perform(
            post("/api/training/sessions")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "id", UUID.randomUUID(),
                            "planWorkoutId", emptyWorkoutId,
                            "startedAt", "2026-12-22T08:00:00Z",
                            "localDate", "2026-12-22"))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("EMPTY_WORKOUT"));

    // Start session 1 to test null elements, INCOMPLETE_SET, NO_COMPLETED_SETS, and DISCARD -> SESSION_CLOSED
    UUID discardedId = UUID.randomUUID();
    JsonNode discardedSession =
        startSession(
            TOKEN_A, discardedId, pushWorkoutId, Instant.parse("2026-12-10T08:00:00Z"), "2026-12-10");
    String seId = discardedSession.get("exercises").get(0).get("id").asText();
    String set1Id = discardedSession.get("exercises").get(0).get("sets").get(0).get("id").asText();

    // Null elements in session exercises / sets -> 400 (not 500)
    mockMvc
        .perform(
            put("/api/training/sessions/" + discardedId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"revision\":2,\"exercises\":[null]}"))
        .andExpect(status().isBadRequest());
    mockMvc
        .perform(
            put("/api/training/sessions/" + discardedId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"revision":2,"exercises":[{"id":"%s","exerciseId":"bench-press","sets":[null]}]}
                    """
                        .formatted(seId)))
        .andExpect(status().isBadRequest());

    // INCOMPLETE_SET (completed set with reps = 0)
    Map<String, Object> incompleteSet = new LinkedHashMap<>();
    incompleteSet.put("id", set1Id);
    incompleteSet.put("kg", 50);
    incompleteSet.put("reps", 0);
    incompleteSet.put("completedAt", "2026-12-10T08:05:00Z");
    mockMvc
        .perform(
            put("/api/training/sessions/" + discardedId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "revision", 2,
                            "exercises",
                            List.of(
                                Map.of(
                                    "id", seId,
                                    "exerciseId", "bench-press",
                                    "sets", List.of(incompleteSet)))))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INCOMPLETE_SET"));

    // NO_COMPLETED_SETS on finish
    mockMvc
        .perform(
            post("/api/training/sessions/" + discardedId + "/finish")
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    mapper.writeValueAsString(
                        Map.of(
                            "revision", 2,
                            "finishedAt", "2026-12-10T08:30:00Z"))))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("NO_COMPLETED_SETS"));

    // Discard then save -> 409 SESSION_CLOSED
    mockMvc
        .perform(
            delete("/api/training/sessions/" + discardedId)
                .header("Authorization", "Bearer " + TOKEN_A))
        .andExpect(status().isNoContent());
    mockMvc
        .perform(
            put("/api/training/sessions/" + discardedId)
                .header("Authorization", "Bearer " + TOKEN_A)
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of("revision", 2, "exercises", List.of()))))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("SESSION_CLOSED"));

    // Finish 3 sessions to verify previousSets on a second session and keyset paging with nextBefore
    List<String> expectedOrder = new ArrayList<>();
    for (int i = 0; i < 3; i++) {
      UUID sid = UUID.randomUUID();
      LocalDate date = LocalDate.of(2026, 12, 12 + i);
      Instant started = Instant.parse(date + "T09:00:00Z");
      JsonNode s = startSession(TOKEN_A, sid, pushWorkoutId, started, date.toString());
      if (i == 1) {
        JsonNode prev = s.get("exercises").get(0).get("previousSets");
        assertThat(prev).hasSize(2);
        assertThat(prev.get(0).get("kg").decimalValue()).isEqualByComparingTo("50");
        assertThat(prev.get(0).get("reps").asInt()).isEqualTo(8);
        assertThat(prev.get(1).get("kg").decimalValue()).isEqualByComparingTo("52.5");
        assertThat(prev.get(1).get("reps").asInt()).isEqualTo(6);
      }
      List<Map<String, Object>> exList =
          List.of(
              Map.of(
                  "id", s.get("exercises").get(0).get("id").asText(),
                  "exerciseId", "bench-press",
                  "sets",
                  List.of(
                      Map.of(
                          "id", s.get("exercises").get(0).get("sets").get(0).get("id").asText(),
                          "kg", 50,
                          "reps", 8,
                          "completedAt", started.plusSeconds(120).toString()),
                      Map.of(
                          "id", s.get("exercises").get(0).get("sets").get(1).get("id").asText(),
                          "kg", new BigDecimal("52.5"),
                          "reps", 6,
                          "completedAt", started.plusSeconds(240).toString()))));
      finishSession(TOKEN_A, sid, 2, started.plusSeconds(1800), exList);
      expectedOrder.add(0, sid.toString()); // newest first
    }

    // Page through with limit=2 then nextBefore -> no gaps, no repeats
    List<String> pagedIds = new ArrayList<>();
    String cursor = null;
    do {
      var req =
          get("/api/training/sessions")
              .header("Authorization", "Bearer " + TOKEN_A)
              .param("limit", "2");
      if (cursor != null) {
        req = req.param("before", cursor);
      }
      MvcResult pageRes = mockMvc.perform(req).andExpect(status().isOk()).andReturn();
      JsonNode page = mapper.readTree(pageRes.getResponse().getContentAsString());
      for (JsonNode item : page.get("items")) {
        pagedIds.add(item.get("id").asText());
      }
      cursor = page.get("nextBefore").isNull() ? null : page.get("nextBefore").asText();
    } while (cursor != null);

    assertThat(pagedIds).containsExactlyElementsOf(expectedOrder);
  }

  private JsonNode startSession(
      String token, UUID sessionId, UUID workoutId, Instant startedAt, String localDate)
      throws Exception {
    MvcResult res =
        mockMvc
            .perform(
                post("/api/training/sessions")
                    .header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        mapper.writeValueAsString(
                            Map.of(
                                "id", sessionId,
                                "planWorkoutId", workoutId,
                                "startedAt", startedAt,
                                "localDate", localDate))))
            .andExpect(status().isCreated())
            .andReturn();
    return mapper.readTree(res.getResponse().getContentAsString());
  }

  private JsonNode finishSession(
      String token,
      UUID sessionId,
      int revision,
      Instant finishedAt,
      List<Map<String, Object>> exercises)
      throws Exception {
    MvcResult res =
        mockMvc
            .perform(
                post("/api/training/sessions/" + sessionId + "/finish")
                    .header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        mapper.writeValueAsString(
                            Map.of(
                                "revision", revision,
                                "finishedAt", finishedAt,
                                "exercises", exercises))))
            .andExpect(status().isOk())
            .andReturn();
    return mapper.readTree(res.getResponse().getContentAsString());
  }

  private List<Map<String, Object>> copyExercisesWithWeights(
      JsonNode session, Map<String, BigDecimal> weightsByExercise, Instant baseTime) {
    List<Map<String, Object>> out = new ArrayList<>();
    int t = 100;
    for (JsonNode ex : session.get("exercises")) {
      String exId = ex.get("exerciseId").asText();
      BigDecimal kg = weightsByExercise.get(exId);
      List<Map<String, Object>> sets = new ArrayList<>();
      for (JsonNode s : ex.get("sets")) {
        Map<String, Object> setMap = new LinkedHashMap<>();
        setMap.put("id", s.get("id").asText());
        setMap.put("kg", kg);
        setMap.put("reps", s.get("reps").asInt());
        setMap.put("completedAt", baseTime.plusSeconds(t).toString());
        t += 120;
        sets.add(setMap);
      }
      Map<String, Object> exMap = new LinkedHashMap<>();
      exMap.put("id", ex.get("id").asText());
      exMap.put("exerciseId", exId);
      exMap.put("sets", sets);
      out.add(exMap);
    }
    return out;
  }
}
