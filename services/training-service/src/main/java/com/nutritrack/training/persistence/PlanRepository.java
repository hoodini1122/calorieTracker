package com.nutritrack.training.persistence;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class PlanRepository {

  public record PlanRow(
      UUID id,
      UUID userId,
      String name,
      LocalDate startDate,
      int durationWeeks,
      boolean active,
      int version,
      UUID lastSaveId,
      Instant createdAt,
      Instant updatedAt) {}

  public record PlanWorkoutRow(UUID id, UUID planId, int dayOfWeek, String name) {}

  public record PlanExerciseRow(
      UUID id,
      UUID planWorkoutId,
      String exerciseId,
      int position,
      int sets,
      int reps,
      int restSec,
      BigDecimal targetKg) {}

  public record FullPlan(
      PlanRow plan, List<PlanWorkoutRow> workouts, Map<UUID, List<PlanExerciseRow>> exercisesByWorkout) {}

  public record PlanWorkoutWithOwner(PlanWorkoutRow workout, PlanRow plan) {}

  private final JdbcClient jdbcClient;

  public PlanRepository(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  public List<FullPlan> findAllByUser(UUID userId) {
    List<PlanRow> plans =
        jdbcClient
            .sql(
                """
                SELECT id, user_id, name, start_date, duration_weeks, active, version,
                       last_save_id, created_at, updated_at
                FROM training_plan
                WHERE user_id = :userId
                ORDER BY active DESC, created_at DESC, id DESC
                """)
            .param("userId", userId)
            .query(PlanRepository::mapPlan)
            .list();
    return loadDetails(plans);
  }

  public Optional<FullPlan> findActiveByUser(UUID userId) {
    Optional<PlanRow> plan =
        jdbcClient
            .sql(
                """
                SELECT id, user_id, name, start_date, duration_weeks, active, version,
                       last_save_id, created_at, updated_at
                FROM training_plan
                WHERE user_id = :userId AND active = TRUE
                """)
            .param("userId", userId)
            .query(PlanRepository::mapPlan)
            .optional();
    return plan.map(p -> loadDetails(List.of(p)).getFirst());
  }

  public Optional<PlanRow> findPlanHeader(UUID planId) {
    return jdbcClient
        .sql(
            """
            SELECT id, user_id, name, start_date, duration_weeks, active, version,
                   last_save_id, created_at, updated_at
            FROM training_plan
            WHERE id = :id
            """)
        .param("id", planId)
        .query(PlanRepository::mapPlan)
        .optional();
  }

  public Optional<PlanRow> lockPlanHeader(UUID planId) {
    return jdbcClient
        .sql(
            """
            SELECT id, user_id, name, start_date, duration_weeks, active, version,
                   last_save_id, created_at, updated_at
            FROM training_plan
            WHERE id = :id
            FOR UPDATE
            """)
        .param("id", planId)
        .query(PlanRepository::mapPlan)
        .optional();
  }

  public Optional<FullPlan> findFullPlan(UUID planId) {
    return findPlanHeader(planId).map(p -> loadDetails(List.of(p)).getFirst());
  }

  public Optional<PlanWorkoutWithOwner> findWorkoutForUser(UUID workoutId, UUID userId) {
    return jdbcClient
        .sql(
            """
            SELECT pw.id AS w_id, pw.plan_id AS w_plan_id, pw.day_of_week AS w_day, pw.name AS w_name,
                   p.id, p.user_id, p.name, p.start_date, p.duration_weeks, p.active, p.version,
                   p.last_save_id, p.created_at, p.updated_at
            FROM plan_workout pw
            JOIN training_plan p ON p.id = pw.plan_id
            WHERE pw.id = :workoutId AND p.user_id = :userId
            """)
        .param("workoutId", workoutId)
        .param("userId", userId)
        .query(
            (rs, rowNum) ->
                new PlanWorkoutWithOwner(
                    new PlanWorkoutRow(
                        rs.getObject("w_id", UUID.class),
                        rs.getObject("w_plan_id", UUID.class),
                        rs.getInt("w_day"),
                        rs.getString("w_name")),
                    mapPlan(rs, rowNum)))
        .optional();
  }

  public List<PlanExerciseRow> findExercisesForWorkout(UUID workoutId) {
    return jdbcClient
        .sql(
            """
            SELECT id, plan_workout_id, exercise_id, position, sets, reps, rest_sec, target_kg
            FROM plan_exercise
            WHERE plan_workout_id = :workoutId
            ORDER BY position ASC
            """)
        .param("workoutId", workoutId)
        .query(PlanRepository::mapExercise)
        .list();
  }

  public boolean anyWorkoutIdBelongsToOtherPlan(Collection<UUID> workoutIds, UUID allowedPlanId) {
    if (workoutIds == null || workoutIds.isEmpty()) {
      return false;
    }
    String sql =
        allowedPlanId == null
            ? "SELECT EXISTS (SELECT 1 FROM plan_workout WHERE id IN (:ids))"
            : "SELECT EXISTS (SELECT 1 FROM plan_workout WHERE id IN (:ids) AND plan_id <> :planId)";
    JdbcClient.StatementSpec spec = jdbcClient.sql(sql).param("ids", workoutIds);
    if (allowedPlanId != null) {
      spec = spec.param("planId", allowedPlanId);
    }
    return Boolean.TRUE.equals(spec.query(Boolean.class).single());
  }

  public boolean anyExerciseIdBelongsToOtherPlan(Collection<UUID> exerciseIds, UUID allowedPlanId) {
    if (exerciseIds == null || exerciseIds.isEmpty()) {
      return false;
    }
    String sql =
        allowedPlanId == null
            ? "SELECT EXISTS (SELECT 1 FROM plan_exercise WHERE id IN (:ids))"
            : """
              SELECT EXISTS (
                SELECT 1
                FROM plan_exercise pe
                JOIN plan_workout pw ON pw.id = pe.plan_workout_id
                WHERE pe.id IN (:ids) AND pw.plan_id <> :planId
              )
              """;
    JdbcClient.StatementSpec spec = jdbcClient.sql(sql).param("ids", exerciseIds);
    if (allowedPlanId != null) {
      spec = spec.param("planId", allowedPlanId);
    }
    return Boolean.TRUE.equals(spec.query(Boolean.class).single());
  }

  public boolean userHasAnyPlan(UUID userId) {
    return Boolean.TRUE.equals(
        jdbcClient
            .sql("SELECT EXISTS (SELECT 1 FROM training_plan WHERE user_id = :userId)")
            .param("userId", userId)
            .query(Boolean.class)
            .single());
  }

  public void insertPlan(PlanRow plan) {
    jdbcClient
        .sql(
            """
            INSERT INTO training_plan
              (id, user_id, name, start_date, duration_weeks, active, version, last_save_id, created_at, updated_at)
            VALUES
              (:id, :userId, :name, :startDate, :durationWeeks, :active, :version, :lastSaveId, :createdAt, :updatedAt)
            """)
        .param("id", plan.id())
        .param("userId", plan.userId())
        .param("name", plan.name())
        .param("startDate", plan.startDate())
        .param("durationWeeks", plan.durationWeeks())
        .param("active", plan.active())
        .param("version", plan.version())
        .param("lastSaveId", plan.lastSaveId())
        .param("createdAt", Timestamp.from(plan.createdAt()))
        .param("updatedAt", Timestamp.from(plan.updatedAt()))
        .update();
  }

  public void updatePlanHeader(
      UUID planId,
      String name,
      LocalDate startDate,
      int durationWeeks,
      int newVersion,
      UUID saveId,
      Instant updatedAt) {
    jdbcClient
        .sql(
            """
            UPDATE training_plan
            SET name = :name,
                start_date = :startDate,
                duration_weeks = :durationWeeks,
                version = :version,
                last_save_id = :saveId,
                updated_at = :updatedAt
            WHERE id = :id
            """)
        .param("id", planId)
        .param("name", name)
        .param("startDate", startDate)
        .param("durationWeeks", durationWeeks)
        .param("version", newVersion)
        .param("saveId", saveId)
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
  }

  public void replaceWorkouts(
      UUID planId, List<PlanWorkoutRow> workouts, List<PlanExerciseRow> exercises) {
    jdbcClient
        .sql("DELETE FROM plan_workout WHERE plan_id = :planId")
        .param("planId", planId)
        .update();
    for (PlanWorkoutRow w : workouts) {
      jdbcClient
          .sql(
              """
              INSERT INTO plan_workout (id, plan_id, day_of_week, name)
              VALUES (:id, :planId, :dayOfWeek, :name)
              """)
          .param("id", w.id())
          .param("planId", w.planId())
          .param("dayOfWeek", w.dayOfWeek())
          .param("name", w.name())
          .update();
    }
    for (PlanExerciseRow ex : exercises) {
      jdbcClient
          .sql(
              """
              INSERT INTO plan_exercise
                (id, plan_workout_id, exercise_id, position, sets, reps, rest_sec, target_kg)
              VALUES
                (:id, :workoutId, :exerciseId, :position, :sets, :reps, :restSec, :targetKg)
              """)
          .param("id", ex.id())
          .param("workoutId", ex.planWorkoutId())
          .param("exerciseId", ex.exerciseId())
          .param("position", ex.position())
          .param("sets", ex.sets())
          .param("reps", ex.reps())
          .param("restSec", ex.restSec())
          .param("targetKg", ex.targetKg())
          .update();
    }
  }

  public void activatePlan(UUID userId, UUID planId, Instant updatedAt) {
    jdbcClient
        .sql(
            """
            UPDATE training_plan
            SET active = FALSE, updated_at = :updatedAt
            WHERE user_id = :userId AND active = TRUE AND id <> :planId
            """)
        .param("userId", userId)
        .param("planId", planId)
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
    jdbcClient
        .sql(
            """
            UPDATE training_plan
            SET active = TRUE, updated_at = :updatedAt
            WHERE id = :planId AND user_id = :userId
            """)
        .param("userId", userId)
        .param("planId", planId)
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
  }

  public void deletePlan(UUID planId) {
    jdbcClient.sql("DELETE FROM training_plan WHERE id = :id").param("id", planId).update();
  }

  public void deleteAllByUser(UUID userId) {
    jdbcClient
        .sql("DELETE FROM training_plan WHERE user_id = :userId")
        .param("userId", userId)
        .update();
  }

  private List<FullPlan> loadDetails(List<PlanRow> plans) {
    if (plans.isEmpty()) {
      return List.of();
    }
    List<UUID> planIds = plans.stream().map(PlanRow::id).toList();
    Map<UUID, List<PlanWorkoutRow>> workoutsByPlan = new HashMap<>();
    List<UUID> workoutIds = new ArrayList<>();
    jdbcClient
        .sql(
            """
            SELECT id, plan_id, day_of_week, name
            FROM plan_workout
            WHERE plan_id IN (:planIds)
            ORDER BY plan_id, day_of_week ASC
            """)
        .param("planIds", planIds)
        .query(
            (rs, rowNum) -> {
              PlanWorkoutRow w =
                  new PlanWorkoutRow(
                      rs.getObject("id", UUID.class),
                      rs.getObject("plan_id", UUID.class),
                      rs.getInt("day_of_week"),
                      rs.getString("name"));
              workoutsByPlan.computeIfAbsent(w.planId(), k -> new ArrayList<>()).add(w);
              workoutIds.add(w.id());
              return null;
            })
        .list();

    Map<UUID, List<PlanExerciseRow>> exercisesByWorkout = new HashMap<>();
    if (!workoutIds.isEmpty()) {
      jdbcClient
          .sql(
              """
              SELECT id, plan_workout_id, exercise_id, position, sets, reps, rest_sec, target_kg
              FROM plan_exercise
              WHERE plan_workout_id IN (:workoutIds)
              ORDER BY plan_workout_id, position ASC
              """)
          .param("workoutIds", workoutIds)
          .query(
              (rs, rowNum) -> {
                PlanExerciseRow ex = mapExercise(rs, rowNum);
                exercisesByWorkout
                    .computeIfAbsent(ex.planWorkoutId(), k -> new ArrayList<>())
                    .add(ex);
                return null;
              })
          .list();
    }

    List<FullPlan> result = new ArrayList<>(plans.size());
    for (PlanRow p : plans) {
      result.add(
          new FullPlan(
              p,
              List.copyOf(workoutsByPlan.getOrDefault(p.id(), List.of())),
              exercisesByWorkout));
    }
    return result;
  }

  private static PlanRow mapPlan(ResultSet rs, int rowNum) throws SQLException {
    return new PlanRow(
        rs.getObject("id", UUID.class),
        rs.getObject("user_id", UUID.class),
        rs.getString("name"),
        rs.getDate("start_date").toLocalDate(),
        rs.getInt("duration_weeks"),
        rs.getBoolean("active"),
        rs.getInt("version"),
        rs.getObject("last_save_id", UUID.class),
        rs.getTimestamp("created_at").toInstant(),
        rs.getTimestamp("updated_at").toInstant());
  }

  private static PlanExerciseRow mapExercise(ResultSet rs, int rowNum) throws SQLException {
    return new PlanExerciseRow(
        rs.getObject("id", UUID.class),
        rs.getObject("plan_workout_id", UUID.class),
        rs.getString("exercise_id"),
        rs.getInt("position"),
        rs.getInt("sets"),
        rs.getInt("reps"),
        rs.getInt("rest_sec"),
        rs.getBigDecimal("target_kg"));
  }
}
