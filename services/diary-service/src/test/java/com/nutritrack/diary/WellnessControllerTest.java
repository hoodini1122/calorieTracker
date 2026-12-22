package com.nutritrack.diary;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.nutritrack.diary.client.FoodCatalogClient;
import com.nutritrack.diary.client.UserGoalsClient;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(
    properties = {
      "spring.datasource.url=jdbc:h2:mem:wellness;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
      "spring.datasource.username=sa",
      "spring.datasource.password=",
      "spring.datasource.driver-class-name=org.h2.Driver",
      "spring.flyway.enabled=true",
      "spring.jpa.hibernate.ddl-auto=validate",
      "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://localhost/unused",
      "nutritrack.diary.food-service-url=http://localhost:8083",
      "nutritrack.diary.user-service-url=http://localhost:8082"
    })
class WellnessControllerTest {

  @Autowired private MockMvc mockMvc;

  @MockitoBean private FoodCatalogClient foodCatalogClient;

  @MockitoBean private UserGoalsClient userGoalsClient;

  @MockitoBean private JwtDecoder jwtDecoder;

  @Test
  void wellnessEndpointsRequireAuthentication() throws Exception {
    mockMvc
        .perform(get("/api/diary/wellness/summary").queryParam("date", "2026-07-22"))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(get("/api/diary/sleep").queryParam("date", "2026-07-22"))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(get("/api/diary/activity").queryParam("date", "2026-07-22"))
        .andExpect(status().isUnauthorized());
    mockMvc
        .perform(get("/api/diary/mood").queryParam("date", "2026-07-22"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  void sleepCrudOrdersNewestFirstIsolatesUsersAndChecksValidation() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002001");
    Jwt other = jwtForUser("00000000-0000-0000-0000-000000002002");

    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T23:18:00Z","endedAt":"2026-07-22T07:00:00Z","qualityScore":84,"note":"Ignored"}
        """);
    MvcResult nap =
        createSleep(
            owner,
            """
            {"startedAt":"2026-07-22T13:00:00Z","endedAt":"2026-07-22T13:30:00Z"}
            """);
    createSleep(
        other,
        """
        {"startedAt":"2026-07-21T22:00:00Z","endedAt":"2026-07-22T06:00:00Z","qualityScore":50}
        """);

    String napId = idOf(nap);

    mockMvc
        .perform(
            get("/api/diary/sleep")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].id").value(napId))
        .andExpect(jsonPath("$[0].durationMin").value(30))
        .andExpect(jsonPath("$[0].qualityScore").value((Object) null))
        .andExpect(jsonPath("$[0].note").doesNotExist())
        .andExpect(jsonPath("$[0].date").value("2026-07-22"))
        .andExpect(jsonPath("$[0].createdAt").exists())
        .andExpect(jsonPath("$[0].source").value("MANUAL"))
        .andExpect(jsonPath("$[0].sourceId").value((Object) null))
        .andExpect(jsonPath("$[1].durationMin").value(462))
        .andExpect(jsonPath("$[1].qualityScore").value(84))
        .andExpect(jsonPath("$[1].note").doesNotExist())
        .andExpect(jsonPath("$[1].source").value("MANUAL"))
        .andExpect(jsonPath("$[1].sourceId").value((Object) null));

    mockMvc
        .perform(
            delete("/api/diary/sleep/{id}", napId)
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(other)))
        .andExpect(status().isNotFound());

    mockMvc
        .perform(
            delete("/api/diary/sleep/{id}", napId)
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isNoContent());

    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-22T07:00:00Z","endedAt":"2026-07-22T07:00:00Z"}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-20T07:00:00Z","endedAt":"2026-07-22T07:01:00Z"}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T07:00:00Z","qualityScore":101}
                    """))
        .andExpect(status().isBadRequest());
  }

  @Test
  void activityAndMoodCrudIsolateUsersAndValidateBounds() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002101");
    Jwt other = jwtForUser("00000000-0000-0000-0000-000000002102");

    MvcResult activity1 =
        mockMvc
            .perform(
                post("/api/diary/activity")
                    .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"steps":1000,"activeMinutes":15,"loggedAt":"2026-07-22T09:00:00Z"}
                        """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.steps").value(1000))
            .andExpect(jsonPath("$.activeMinutes").value(15))
            .andExpect(jsonPath("$.date").value("2026-07-22"))
            .andExpect(jsonPath("$.loggedAt").value("2026-07-22T09:00:00Z"))
            .andExpect(jsonPath("$.createdAt").exists())
            .andExpect(jsonPath("$.source").value("MANUAL"))
            .andExpect(jsonPath("$.sourceId").value((Object) null))
            .andReturn();

    mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"steps":1000001}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            delete("/api/diary/activity/{id}", idOf(activity1))
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(other)))
        .andExpect(status().isNotFound());

    mockMvc
        .perform(
            delete("/api/diary/activity/{id}", idOf(activity1))
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isNoContent());

    MvcResult mood1 =
        mockMvc
            .perform(
                post("/api/diary/mood")
                    .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"score":4,"label":"Good","loggedAt":"2026-07-22T18:00:00Z"}
                        """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.score").value(4))
            .andExpect(jsonPath("$.label").value("Good"))
            .andExpect(jsonPath("$.date").value("2026-07-22"))
            .andExpect(jsonPath("$.loggedAt").value("2026-07-22T18:00:00Z"))
            .andExpect(jsonPath("$.createdAt").exists())
            .andReturn();

    mockMvc
        .perform(
            post("/api/diary/mood")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"score":6,"label":"Invalid"}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            delete("/api/diary/mood/{id}", idOf(mood1))
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(other)))
        .andExpect(status().isNotFound());

    mockMvc
        .perform(
            delete("/api/diary/mood/{id}", idOf(mood1))
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isNoContent());
  }

  @Test
  void healthConnectUpsertCreatesThenUpdatesWithoutDuplicating() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002501");
    Jwt other = jwtForUser("00000000-0000-0000-0000-000000002502");

    MvcResult createdSleep =
        mockMvc
            .perform(
                post("/api/diary/sleep")
                    .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T06:00:00Z","qualityScore":72,"source":"HEALTH_CONNECT","sourceId":"hc-sleep-uuid-1"}
                        """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.durationMin").value(420))
            .andExpect(jsonPath("$.note").doesNotExist())
            .andExpect(jsonPath("$.source").value("HEALTH_CONNECT"))
            .andExpect(jsonPath("$.sourceId").value("hc-sleep-uuid-1"))
            .andReturn();

    String sleepId = idOf(createdSleep);

    // Same (user, HEALTH_CONNECT, sourceId) updates in place and recomputes wakeDate & durationMin
    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-22T22:30:00Z","endedAt":"2026-07-23T06:30:00Z","qualityScore":88,"source":"HEALTH_CONNECT","sourceId":"hc-sleep-uuid-1"}
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(sleepId))
        .andExpect(jsonPath("$.durationMin").value(480))
        .andExpect(jsonPath("$.qualityScore").value(88))
        .andExpect(jsonPath("$.note").doesNotExist())
        .andExpect(jsonPath("$.date").value("2026-07-23"))
        .andExpect(jsonPath("$.source").value("HEALTH_CONNECT"))
        .andExpect(jsonPath("$.sourceId").value("hc-sleep-uuid-1"));

    mockMvc
        .perform(
            get("/api/diary/sleep")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    mockMvc
        .perform(
            get("/api/diary/sleep")
                .queryParam("date", "2026-07-23")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(sleepId))
        .andExpect(jsonPath("$[0].source").value("HEALTH_CONNECT"))
        .andExpect(jsonPath("$[0].sourceId").value("hc-sleep-uuid-1"));

    // Different user with the same sourceId gets its own row
    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(other))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-22T23:00:00Z","endedAt":"2026-07-23T07:00:00Z","source":"HEALTH_CONNECT","sourceId":"hc-sleep-uuid-1"}
                    """))
        .andExpect(status().isCreated());

    // Activity upsert: create (201) then update (200) on same (user, HEALTH_CONNECT, sourceId)
    MvcResult createdActivity =
        mockMvc
            .perform(
                post("/api/diary/activity")
                    .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        """
                        {"steps":3200,"activeMinutes":15,"loggedAt":"2026-07-22T12:00:00Z","source":"HEALTH_CONNECT","sourceId":"hc-act-uuid-1"}
                        """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.source").value("HEALTH_CONNECT"))
            .andExpect(jsonPath("$.sourceId").value("hc-act-uuid-1"))
            .andReturn();

    String activityId = idOf(createdActivity);

    mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"steps":6400,"activeMinutes":28,"loggedAt":"2026-07-23T12:00:00Z","source":"HEALTH_CONNECT","sourceId":"hc-act-uuid-1"}
                    """))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(activityId))
        .andExpect(jsonPath("$.steps").value(6400))
        .andExpect(jsonPath("$.activeMinutes").value(28))
        .andExpect(jsonPath("$.date").value("2026-07-23"))
        .andExpect(jsonPath("$.source").value("HEALTH_CONNECT"))
        .andExpect(jsonPath("$.sourceId").value("hc-act-uuid-1"));

    mockMvc
        .perform(
            get("/api/diary/activity")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));

    mockMvc
        .perform(
            get("/api/diary/activity")
                .queryParam("date", "2026-07-23")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(activityId))
        .andExpect(jsonPath("$[0].source").value("HEALTH_CONNECT"))
        .andExpect(jsonPath("$[0].sourceId").value("hc-act-uuid-1"));
  }

  @Test
  void sourceValidationRejectsForbiddenSourceIdMissingSourceIdOversizedAndLowercase()
      throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002601");

    // sourceId forbidden for MANUAL (explicit and defaulted)
    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T07:00:00Z","source":"MANUAL","sourceId":"bad"}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"steps":1000,"sourceId":"bad"}
                    """))
        .andExpect(status().isBadRequest());

    // sourceId required for HEALTH_CONNECT
    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T07:00:00Z","source":"HEALTH_CONNECT"}
                    """))
        .andExpect(status().isBadRequest());

    mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"steps":1000,"source":"HEALTH_CONNECT","sourceId":"   "}
                    """))
        .andExpect(status().isBadRequest());

    // sourceId max length 128
    mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"steps":1000,"source":"HEALTH_CONNECT","sourceId":"%s"}
                    """
                        .formatted("x".repeat(129))))
        .andExpect(status().isBadRequest());

    // case-sensitive source enum
    mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    """
                    {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T07:00:00Z","source":"manual"}
                    """))
        .andExpect(status().isBadRequest());
  }

  @Test
  void wellnessSummaryAggregatesManualAndHealthConnectWithoutChangingShape() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002701");

    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T07:00:00Z","qualityScore":85,"source":"HEALTH_CONNECT","sourceId":"hc-sum-sleep"}
        """);
    createActivity(
        owner,
        """
        {"steps":3000,"activeMinutes":10,"loggedAt":"2026-07-22T08:00:00Z","source":"MANUAL"}
        """);
    MvcResult latestHcActivity =
        createActivity(
            owner,
            """
            {"steps":4500,"activeMinutes":20,"loggedAt":"2026-07-22T18:00:00Z","source":"HEALTH_CONNECT","sourceId":"hc-sum-act"}
            """);

    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sleep.durationMin").value(480))
        .andExpect(jsonPath("$.sleep.source").doesNotExist())
        .andExpect(jsonPath("$.sleep.sourceId").doesNotExist())
        .andExpect(jsonPath("$.activity.activityId").value(idOf(latestHcActivity)))
        .andExpect(jsonPath("$.activity.steps").value(7500))
        .andExpect(jsonPath("$.activity.activeMinutes").value(30))
        .andExpect(jsonPath("$.activity.source").doesNotExist())
        .andExpect(jsonPath("$.activity.sourceId").doesNotExist())
        .andExpect(jsonPath("$.mood").value((Object) null));
  }

  @Test
  void wellnessSummaryAggregatesLogsReturnsTargetsAndIsolatesUsers() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002201");
    Jwt other = jwtForUser("00000000-0000-0000-0000-000000002202");

    // Empty day still returns targets with null domain objects
    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.date").value("2026-07-22"))
        .andExpect(jsonPath("$.targets.steps").value(10000))
        .andExpect(jsonPath("$.targets.activeMinutes").value(45))
        .andExpect(jsonPath("$.targets.sleepMin").value(480))
        .andExpect(jsonPath("$.sleep").value((Object) null))
        .andExpect(jsonPath("$.activity").value((Object) null))
        .andExpect(jsonPath("$.mood").value((Object) null))
        .andExpect(jsonPath("$.sleepDebtMin").value((Object) null))
        .andExpect(jsonPath("$.scheduleScore").value((Object) null));

    // Add logs for another user on the same date (must never leak into owner's summary)
    createSleep(
        other,
        """
        {"startedAt":"2026-07-21T21:00:00Z","endedAt":"2026-07-22T05:00:00Z","qualityScore":40}
        """);
    createActivity(
        other,
        """
        {"steps":50000,"activeMinutes":200,"loggedAt":"2026-07-22T10:00:00Z"}
        """);
    createMood(
        other,
        """
        {"score":1,"label":"Awful","loggedAt":"2026-07-22T10:00:00Z"}
        """);

    // Add owner logs: 2 sleeps, 2 activities, 2 moods
    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T22:00:00Z","endedAt":"2026-07-22T04:00:00Z","qualityScore":55}
        """);
    MvcResult latestSleep =
        createSleep(
            owner,
            """
            {"startedAt":"2026-07-21T23:18:00Z","endedAt":"2026-07-22T07:00:00Z","qualityScore":84}
            """);
    createActivity(
        owner,
        """
        {"steps":4000,"activeMinutes":12,"loggedAt":"2026-07-22T08:00:00Z"}
        """);
    MvcResult latestActivity =
        createActivity(
            owner,
            """
            {"steps":5420,"activeMinutes":20,"loggedAt":"2026-07-22T17:30:00Z"}
            """);
    createMood(
        owner,
        """
        {"score":3,"label":"Okay","loggedAt":"2026-07-22T09:00:00Z"}
        """);
    MvcResult latestMood =
        createMood(
            owner,
            """
            {"score":4,"label":"Good","loggedAt":"2026-07-22T20:00:00Z"}
            """);

    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.date").value("2026-07-22"))
        .andExpect(jsonPath("$.targets.steps").value(10000))
        .andExpect(jsonPath("$.targets.activeMinutes").value(45))
        .andExpect(jsonPath("$.targets.sleepMin").value(480))
        .andExpect(jsonPath("$.sleep.sleepId").value(idOf(latestSleep)))
        .andExpect(jsonPath("$.sleep.durationMin").value(462))
        .andExpect(jsonPath("$.sleep.qualityScore").value(84))
        .andExpect(jsonPath("$.sleep.qualityLabel").value("Good"))
        .andExpect(jsonPath("$.sleep.bedtime").value("23:18"))
        .andExpect(jsonPath("$.sleep.wakeTime").value("07:00"))
        .andExpect(jsonPath("$.activity.activityId").value(idOf(latestActivity)))
        .andExpect(jsonPath("$.activity.steps").value(9420))
        .andExpect(jsonPath("$.activity.activeMinutes").value(32))
        .andExpect(jsonPath("$.mood.moodId").value(idOf(latestMood)))
        .andExpect(jsonPath("$.mood.score").value(4))
        .andExpect(jsonPath("$.mood.label").value("Good"))
        .andExpect(jsonPath("$.sleepDebtMin").value(18))
        .andExpect(jsonPath("$.scheduleScore").value((Object) null));
  }

  @Test
  void wellnessSummaryHandlesNullQualityScoreAndNullActiveMinutes() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002301");

    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T06:00:00Z"}
        """);
    createActivity(
        owner,
        """
        {"steps":2500,"loggedAt":"2026-07-22T12:00:00Z"}
        """);

    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sleep.qualityScore").value((Object) null))
        .andExpect(jsonPath("$.sleep.qualityLabel").value((Object) null))
        .andExpect(jsonPath("$.activity.steps").value(2500))
        .andExpect(jsonPath("$.activity.activeMinutes").value((Object) null))
        .andExpect(jsonPath("$.mood").value((Object) null));
  }

  @Test
  void wellnessSummaryFormatsBedtimeAndWakeTimeInRequestedZone() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002401");

    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T23:18:00+02:00","endedAt":"2026-07-22T07:00:00+02:00","qualityScore":70}
        """);

    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .queryParam("zone", "Europe/Amsterdam")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sleep.qualityLabel").value("Fair"))
        .andExpect(jsonPath("$.sleep.bedtime").value("23:18"))
        .andExpect(jsonPath("$.sleep.wakeTime").value("07:00"))
        .andExpect(jsonPath("$.sleepDebtMin").value(18))
        .andExpect(jsonPath("$.scheduleScore").value((Object) null));
  }

  @Test
  void wellnessSummaryComputesRollingSevenNightDebtAndScheduleScore() throws Exception {
    Jwt owner = jwtForUser("00000000-0000-0000-0000-000000002801");
    Jwt other = jwtForUser("00000000-0000-0000-0000-000000002802");

    // Outside the 7-night window [2026-07-16..2026-07-22]: must be ignored
    createSleep(
        owner,
        """
        {"startedAt":"2026-07-14T23:00:00Z","endedAt":"2026-07-15T04:00:00Z"}
        """);
    // Other user inside window: must be ignored
    createSleep(
        other,
        """
        {"startedAt":"2026-07-20T01:00:00Z","endedAt":"2026-07-20T05:00:00Z"}
        """);

    // Single night inside window: debt available immediately, schedule score still null
    createSleep(
        owner,
        """
        {"startedAt":"2026-07-15T23:00:00Z","endedAt":"2026-07-16T06:00:00Z"}
        """);
    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sleep").value((Object) null))
        .andExpect(jsonPath("$.sleepDebtMin").value(60))
        .andExpect(jsonPath("$.scheduleScore").value((Object) null));

    // Add an oversleep night (540m -> +0 debt) with identical bedtime/wake times
    createSleep(
        owner,
        """
        {"startedAt":"2026-07-20T22:00:00Z","endedAt":"2026-07-21T07:00:00Z"}
        """);
    // Add requested night (420m -> +60 debt)
    createSleep(
        owner,
        """
        {"startedAt":"2026-07-21T23:00:00Z","endedAt":"2026-07-22T06:00:00Z"}
        """);

    mockMvc
        .perform(
            get("/api/diary/wellness/summary")
                .queryParam("date", "2026-07-22")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(owner)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.sleep.durationMin").value(420))
        .andExpect(jsonPath("$.sleepDebtMin").value(120))
        .andExpect(jsonPath("$.scheduleScore").value(76));
  }

  private MvcResult createSleep(Jwt jwt, String body) throws Exception {
    return mockMvc
        .perform(
            post("/api/diary/sleep")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(jwt))
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isCreated())
        .andReturn();
  }

  private MvcResult createActivity(Jwt jwt, String body) throws Exception {
    return mockMvc
        .perform(
            post("/api/diary/activity")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(jwt))
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isCreated())
        .andReturn();
  }

  private MvcResult createMood(Jwt jwt, String body) throws Exception {
    return mockMvc
        .perform(
            post("/api/diary/mood")
                .with(SecurityMockMvcRequestPostProcessors.jwt().jwt(jwt))
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
        .andExpect(status().isCreated())
        .andReturn();
  }

  private String idOf(MvcResult result) throws Exception {
    return JsonPath.read(result.getResponse().getContentAsString(), "$.id");
  }

  private Jwt jwtForUser(String subject) {
    return Jwt.withTokenValue("token")
        .header("alg", "none")
        .subject(subject)
        .claim("roles", List.of("USER"))
        .build();
  }
}
