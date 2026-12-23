package com.nutritrack.training.persistence;

import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.SessionStatus;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class SessionRepository {

  public record SessionRow(
      UUID id,
      UUID userId,
      SessionStatus status,
      UUID planId,
      UUID planWorkoutId,
      String planName,
      String name,
      LocalDate localDate,
      Instant startedAt,
      Instant finishedAt,
      int revision,
      Instant updatedAt) {}

  public record SessionExerciseRow(
      UUID id,
      UUID sessionId,
      String exerciseId,
      int position,
      LoadMode loadMode,
      MuscleGroup primaryGroup,
      int plannedSets,
      Integer plannedReps,
      int restSec) {}

  public record SessionSetRow(
      UUID id,
      UUID sessionExerciseId,
      int position,
      BigDecimal kg,
      Integer reps,
      Instant completedAt) {}

  public record FullSession(
      SessionRow session,
      List<SessionExerciseRow> exercises,
      Map<UUID, List<SessionSetRow>> setsByExercise) {}

  public record CompletedSetRecord(
      UUID sessionId,
      LocalDate localDate,
      Instant startedAt,
      String exerciseId,
      LoadMode loadMode,
      MuscleGroup primaryGroup,
      UUID setId,
      int setPosition,
      BigDecimal kg,
      int reps,
      Instant completedAt) {}

  private final JdbcClient jdbcClient;

  public SessionRepository(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  public Optional<SessionRow> findHeader(UUID sessionId) {
    return jdbcClient
        .sql(
            """
            SELECT id, user_id, status, plan_id, plan_workout_id, plan_name, name,
                   local_date, started_at, finished_at, revision, updated_at
            FROM workout_session
            WHERE id = :id
            """)
        .param("id", sessionId)
        .query(SessionRepository::mapSession)
        .optional();
  }

  public Optional<SessionRow> lockHeader(UUID sessionId) {
    return jdbcClient
        .sql(
            """
            SELECT id, user_id, status, plan_id, plan_workout_id, plan_name, name,
                   local_date, started_at, finished_at, revision, updated_at
            FROM workout_session
            WHERE id = :id
            FOR UPDATE
            """)
        .param("id", sessionId)
        .query(SessionRepository::mapSession)
        .optional();
  }

  public Optional<SessionRow> findActiveByUser(UUID userId) {
    return jdbcClient
        .sql(
            """
            SELECT id, user_id, status, plan_id, plan_workout_id, plan_name, name,
                   local_date, started_at, finished_at, revision, updated_at
            FROM workout_session
            WHERE user_id = :userId AND status = 'IN_PROGRESS'
            """)
        .param("userId", userId)
        .query(SessionRepository::mapSession)
        .optional();
  }

  public Optional<FullSession> loadFullSession(SessionRow session) {
    if (session == null) {
      return Optional.empty();
    }
    return Optional.of(loadDetails(List.of(session)).getFirst());
  }

  public List<FullSession> findFinishedInDateRange(UUID userId, LocalDate from, LocalDate to) {
    List<SessionRow> sessions =
        jdbcClient
            .sql(
                """
                SELECT id, user_id, status, plan_id, plan_workout_id, plan_name, name,
                       local_date, started_at, finished_at, revision, updated_at
                FROM workout_session
                WHERE user_id = :userId
                  AND status = 'FINISHED'
                  AND local_date BETWEEN :from AND :to
                ORDER BY local_date DESC, started_at DESC, id DESC
                """)
            .param("userId", userId)
            .param("from", from)
            .param("to", to)
            .query(SessionRepository::mapSession)
            .list();
    return loadDetails(sessions);
  }

  public List<FullSession> findFinishedPage(
      UUID userId,
      LocalDate from,
      LocalDate to,
      LocalDate cursorDate,
      Instant cursorStartedAt,
      UUID cursorId,
      int limitPlusOne) {
    StringBuilder sql =
        new StringBuilder(
            """
            SELECT id, user_id, status, plan_id, plan_workout_id, plan_name, name,
                   local_date, started_at, finished_at, revision, updated_at
            FROM workout_session
            WHERE user_id = :userId
              AND status = 'FINISHED'
            """);
    Map<String, Object> params = new HashMap<>();
    params.put("userId", userId);
    params.put("limit", limitPlusOne);

    if (from != null) {
      sql.append(" AND local_date >= :from");
      params.put("from", from);
    }
    if (to != null) {
      sql.append(" AND local_date <= :to");
      params.put("to", to);
    }
    if (cursorDate != null && cursorStartedAt != null && cursorId != null) {
      sql.append(
          """
           AND (
             local_date < :cDate
             OR (local_date = :cDate AND started_at < :cStart)
             OR (local_date = :cDate AND started_at = :cStart AND id < :cId)
           )
          """);
      params.put("cDate", cursorDate);
      params.put("cStart", Timestamp.from(cursorStartedAt));
      params.put("cId", cursorId);
    }
    sql.append(" ORDER BY local_date DESC, started_at DESC, id DESC LIMIT :limit");

    JdbcClient.StatementSpec spec = jdbcClient.sql(sql.toString());
    for (Map.Entry<String, Object> e : params.entrySet()) {
      spec = spec.param(e.getKey(), e.getValue());
    }
    List<SessionRow> rows = spec.query(SessionRepository::mapSession).list();
    return loadDetails(rows);
  }

  public boolean anySessionExerciseIdBelongsToOtherSession(
      Collection<UUID> ids, UUID allowedSessionId) {
    if (ids == null || ids.isEmpty()) {
      return false;
    }
    return Boolean.TRUE.equals(
        jdbcClient
            .sql(
                """
                SELECT EXISTS (
                  SELECT 1 FROM session_exercise
                  WHERE id IN (:ids) AND session_id <> :sessionId
                )
                """)
            .param("ids", ids)
            .param("sessionId", allowedSessionId)
            .query(Boolean.class)
            .single());
  }

  public boolean anySessionSetIdBelongsToOtherSession(Collection<UUID> ids, UUID allowedSessionId) {
    if (ids == null || ids.isEmpty()) {
      return false;
    }
    return Boolean.TRUE.equals(
        jdbcClient
            .sql(
                """
                SELECT EXISTS (
                  SELECT 1
                  FROM session_set ss
                  JOIN session_exercise se ON se.id = ss.session_exercise_id
                  WHERE ss.id IN (:ids) AND se.session_id <> :sessionId
                )
                """)
            .param("ids", ids)
            .param("sessionId", allowedSessionId)
            .query(Boolean.class)
            .single());
  }

  public void insertSession(SessionRow session) {
    jdbcClient
        .sql(
            """
            INSERT INTO workout_session
              (id, user_id, status, plan_id, plan_workout_id, plan_name, name,
               local_date, started_at, finished_at, revision, updated_at)
            VALUES
              (:id, :userId, :status, :planId, :planWorkoutId, :planName, :name,
               :localDate, :startedAt, :finishedAt, :revision, :updatedAt)
            """)
        .param("id", session.id())
        .param("userId", session.userId())
        .param("status", session.status().name())
        .param("planId", session.planId())
        .param("planWorkoutId", session.planWorkoutId())
        .param("planName", session.planName())
        .param("name", session.name())
        .param("localDate", session.localDate())
        .param("startedAt", Timestamp.from(session.startedAt()))
        .param("finishedAt", session.finishedAt() == null ? null : Timestamp.from(session.finishedAt()))
        .param("revision", session.revision())
        .param("updatedAt", Timestamp.from(session.updatedAt()))
        .update();
  }

  public void replaceExercisesAndSets(
      UUID sessionId, List<SessionExerciseRow> exercises, List<SessionSetRow> sets) {
    jdbcClient
        .sql("DELETE FROM session_exercise WHERE session_id = :sessionId")
        .param("sessionId", sessionId)
        .update();
    for (SessionExerciseRow ex : exercises) {
      jdbcClient
          .sql(
              """
              INSERT INTO session_exercise
                (id, session_id, exercise_id, position, load_mode, primary_group,
                 planned_sets, planned_reps, rest_sec)
              VALUES
                (:id, :sessionId, :exerciseId, :position, :loadMode, :primaryGroup,
                 :plannedSets, :plannedReps, :restSec)
              """)
          .param("id", ex.id())
          .param("sessionId", ex.sessionId())
          .param("exerciseId", ex.exerciseId())
          .param("position", ex.position())
          .param("loadMode", ex.loadMode().name())
          .param("primaryGroup", ex.primaryGroup().name())
          .param("plannedSets", ex.plannedSets())
          .param("plannedReps", ex.plannedReps())
          .param("restSec", ex.restSec())
          .update();
    }
    for (SessionSetRow s : sets) {
      jdbcClient
          .sql(
              """
              INSERT INTO session_set
                (id, session_exercise_id, position, kg, reps, completed_at)
              VALUES
                (:id, :sessionExerciseId, :position, :kg, :reps, :completedAt)
              """)
          .param("id", s.id())
          .param("sessionExerciseId", s.sessionExerciseId())
          .param("position", s.position())
          .param("kg", s.kg())
          .param("reps", s.reps())
          .param("completedAt", s.completedAt() == null ? null : Timestamp.from(s.completedAt()))
          .update();
    }
  }

  public void updateRevision(UUID sessionId, int revision, Instant updatedAt) {
    jdbcClient
        .sql(
            """
            UPDATE workout_session
            SET revision = :revision, updated_at = :updatedAt
            WHERE id = :id
            """)
        .param("id", sessionId)
        .param("revision", revision)
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
  }

  public void markFinished(UUID sessionId, int revision, Instant finishedAt, Instant updatedAt) {
    jdbcClient
        .sql(
            """
            UPDATE workout_session
            SET status = 'FINISHED', revision = :revision, finished_at = :finishedAt, updated_at = :updatedAt
            WHERE id = :id
            """)
        .param("id", sessionId)
        .param("revision", revision)
        .param("finishedAt", Timestamp.from(finishedAt))
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
  }

  public void markDiscardedAndClear(UUID sessionId, Instant updatedAt) {
    jdbcClient
        .sql("DELETE FROM session_exercise WHERE session_id = :sessionId")
        .param("sessionId", sessionId)
        .update();
    jdbcClient
        .sql(
            """
            UPDATE workout_session
            SET status = 'DISCARDED', updated_at = :updatedAt
            WHERE id = :id
            """)
        .param("id", sessionId)
        .param("updatedAt", Timestamp.from(updatedAt))
        .update();
  }

  public void deleteAllByUser(UUID userId) {
    jdbcClient
        .sql("DELETE FROM workout_session WHERE user_id = :userId")
        .param("userId", userId)
        .update();
  }

  /**
   * Returns completed sets for the given exercises across all FINISHED sessions of the user that started strictly
   * before {@code (beforeStartedAt, beforeSessionId)}. If {@code beforeSessionId} is null, compares solely by
   * {@code started_at < beforeStartedAt}.
   */
  public List<CompletedSetRecord> findCompletedSetsBefore(
      UUID userId,
      Collection<String> exerciseIds,
      Instant beforeStartedAt,
      UUID beforeSessionId) {
    if (exerciseIds == null || exerciseIds.isEmpty()) {
      return List.of();
    }
    String whereBefore =
        beforeSessionId == null
            ? "ws.started_at < :beforeStartedAt"
            : "(ws.started_at < :beforeStartedAt OR (ws.started_at = :beforeStartedAt AND ws.id < :beforeSessionId))";
    String sql =
        """
        SELECT ws.id AS session_id, ws.local_date, ws.started_at,
               se.exercise_id, se.load_mode, se.primary_group,
               ss.id AS set_id, ss.position AS set_pos, ss.kg, ss.reps, ss.completed_at
        FROM workout_session ws
        JOIN session_exercise se ON se.session_id = ws.id
        JOIN session_set ss ON ss.session_exercise_id = se.id
        WHERE ws.user_id = :userId
          AND ws.status = 'FINISHED'
          AND ss.completed_at IS NOT NULL
          AND se.exercise_id IN (:exerciseIds)
          AND %s
        ORDER BY ws.started_at DESC, ws.id DESC, se.position ASC, ss.position ASC
        """
            .formatted(whereBefore);
    JdbcClient.StatementSpec spec =
        jdbcClient
            .sql(sql)
            .param("userId", userId)
            .param("exerciseIds", exerciseIds)
            .param("beforeStartedAt", Timestamp.from(beforeStartedAt));
    if (beforeSessionId != null) {
      spec = spec.param("beforeSessionId", beforeSessionId);
    }
    return spec.query(SessionRepository::mapCompletedSet).list();
  }

  public List<CompletedSetRecord> findAllCompletedSetsForExercise(UUID userId, String exerciseId) {
    return jdbcClient
        .sql(
            """
            SELECT ws.id AS session_id, ws.local_date, ws.started_at,
                   se.exercise_id, se.load_mode, se.primary_group,
                   ss.id AS set_id, ss.position AS set_pos, ss.kg, ss.reps, ss.completed_at
            FROM workout_session ws
            JOIN session_exercise se ON se.session_id = ws.id
            JOIN session_set ss ON ss.session_exercise_id = se.id
            WHERE ws.user_id = :userId
              AND ws.status = 'FINISHED'
              AND ss.completed_at IS NOT NULL
              AND se.exercise_id = :exerciseId
            ORDER BY ws.local_date DESC, ws.started_at DESC, ws.id DESC, se.position ASC, ss.position ASC
            """)
        .param("userId", userId)
        .param("exerciseId", exerciseId)
        .query(SessionRepository::mapCompletedSet)
        .list();
  }

  private List<FullSession> loadDetails(List<SessionRow> sessions) {
    if (sessions.isEmpty()) {
      return List.of();
    }
    List<UUID> sessionIds = sessions.stream().map(SessionRow::id).toList();
    Map<UUID, List<SessionExerciseRow>> exercisesBySession = new LinkedHashMap<>();
    List<UUID> exerciseIds = new ArrayList<>();
    jdbcClient
        .sql(
            """
            SELECT id, session_id, exercise_id, position, load_mode, primary_group,
                   planned_sets, planned_reps, rest_sec
            FROM session_exercise
            WHERE session_id IN (:sessionIds)
            ORDER BY session_id, position ASC
            """)
        .param("sessionIds", sessionIds)
        .query(
            (rs, rowNum) -> {
              SessionExerciseRow ex = mapExercise(rs, rowNum);
              exercisesBySession.computeIfAbsent(ex.sessionId(), k -> new ArrayList<>()).add(ex);
              exerciseIds.add(ex.id());
              return null;
            })
        .list();

    Map<UUID, List<SessionSetRow>> setsByExercise = new HashMap<>();
    if (!exerciseIds.isEmpty()) {
      jdbcClient
          .sql(
              """
              SELECT id, session_exercise_id, position, kg, reps, completed_at
              FROM session_set
              WHERE session_exercise_id IN (:exerciseIds)
              ORDER BY session_exercise_id, position ASC
              """)
          .param("exerciseIds", exerciseIds)
          .query(
              (rs, rowNum) -> {
                SessionSetRow s = mapSet(rs, rowNum);
                setsByExercise
                    .computeIfAbsent(s.sessionExerciseId(), k -> new ArrayList<>())
                    .add(s);
                return null;
              })
          .list();
    }

    List<FullSession> result = new ArrayList<>(sessions.size());
    for (SessionRow s : sessions) {
      result.add(
          new FullSession(
              s,
              List.copyOf(exercisesBySession.getOrDefault(s.id(), List.of())),
              setsByExercise));
    }
    return result;
  }

  private static SessionRow mapSession(ResultSet rs, int rowNum) throws SQLException {
    Timestamp finished = rs.getTimestamp("finished_at");
    return new SessionRow(
        rs.getObject("id", UUID.class),
        rs.getObject("user_id", UUID.class),
        SessionStatus.valueOf(rs.getString("status")),
        rs.getObject("plan_id", UUID.class),
        rs.getObject("plan_workout_id", UUID.class),
        rs.getString("plan_name"),
        rs.getString("name"),
        rs.getDate("local_date").toLocalDate(),
        rs.getTimestamp("started_at").toInstant(),
        finished == null ? null : finished.toInstant(),
        rs.getInt("revision"),
        rs.getTimestamp("updated_at").toInstant());
  }

  private static SessionExerciseRow mapExercise(ResultSet rs, int rowNum) throws SQLException {
    Integer plannedReps = rs.getObject("planned_reps", Integer.class);
    return new SessionExerciseRow(
        rs.getObject("id", UUID.class),
        rs.getObject("session_id", UUID.class),
        rs.getString("exercise_id"),
        rs.getInt("position"),
        LoadMode.valueOf(rs.getString("load_mode")),
        MuscleGroup.valueOf(rs.getString("primary_group")),
        rs.getInt("planned_sets"),
        plannedReps,
        rs.getInt("rest_sec"));
  }

  private static SessionSetRow mapSet(ResultSet rs, int rowNum) throws SQLException {
    Timestamp completed = rs.getTimestamp("completed_at");
    return new SessionSetRow(
        rs.getObject("id", UUID.class),
        rs.getObject("session_exercise_id", UUID.class),
        rs.getInt("position"),
        rs.getBigDecimal("kg"),
        rs.getObject("reps", Integer.class),
        completed == null ? null : completed.toInstant());
  }

  private static CompletedSetRecord mapCompletedSet(ResultSet rs, int rowNum) throws SQLException {
    return new CompletedSetRecord(
        rs.getObject("session_id", UUID.class),
        rs.getDate("local_date").toLocalDate(),
        rs.getTimestamp("started_at").toInstant(),
        rs.getString("exercise_id"),
        LoadMode.valueOf(rs.getString("load_mode")),
        MuscleGroup.valueOf(rs.getString("primary_group")),
        rs.getObject("set_id", UUID.class),
        rs.getInt("set_pos"),
        rs.getBigDecimal("kg"),
        rs.getInt("reps"),
        rs.getTimestamp("completed_at").toInstant());
  }
}
