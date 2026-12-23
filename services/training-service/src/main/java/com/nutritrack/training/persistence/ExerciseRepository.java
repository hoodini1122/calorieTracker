package com.nutritrack.training.persistence;

import com.nutritrack.training.domain.Equipment;
import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.MuscleGroup;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ExerciseRepository {

  public record MuscleRef(MuscleGroup group, String label, List<String> mapKeys) {}

  public record ExerciseDefaults(int sets, int reps, int restSec) {}

  public record ExerciseRow(
      String id,
      String name,
      Equipment equipment,
      LoadMode loadMode,
      MuscleRef primary,
      List<MuscleRef> secondary,
      ExerciseDefaults defaults,
      boolean active) {}

  private final JdbcClient jdbcClient;

  public ExerciseRepository(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  public List<ExerciseRow> findActive(
      Collection<MuscleGroup> groups, Collection<Equipment> equipments, String query) {
    StringBuilder sql =
        new StringBuilder(
            """
            SELECT id, name, equipment, load_mode, primary_group, primary_keys,
                   default_sets, default_reps, default_rest_sec, active
            FROM exercise
            WHERE active = TRUE
            """);
    Map<String, Object> params = new HashMap<>();
    if (groups != null && !groups.isEmpty()) {
      sql.append(" AND primary_group IN (:groups)");
      params.put("groups", groups.stream().map(Enum::name).toList());
    }
    if (equipments != null && !equipments.isEmpty()) {
      sql.append(" AND equipment IN (:equipments)");
      params.put("equipments", equipments.stream().map(Enum::name).toList());
    }
    if (query != null && !query.isBlank()) {
      sql.append(" AND LOWER(name) LIKE :q");
      params.put("q", "%" + query.trim().toLowerCase() + "%");
    }
    sql.append(" ORDER BY name ASC, id ASC");

    JdbcClient.StatementSpec spec = jdbcClient.sql(sql.toString());
    for (Map.Entry<String, Object> e : params.entrySet()) {
      spec = spec.param(e.getKey(), e.getValue());
    }
    List<BaseExercise> base = spec.query(ExerciseRepository::mapBase).list();
    return attachSecondary(base);
  }

  public Optional<ExerciseRow> findById(String id) {
    Optional<BaseExercise> base =
        jdbcClient
            .sql(
                """
                SELECT id, name, equipment, load_mode, primary_group, primary_keys,
                       default_sets, default_reps, default_rest_sec, active
                FROM exercise
                WHERE id = :id
                """)
            .param("id", id)
            .query(ExerciseRepository::mapBase)
            .optional();
    return base.map(b -> attachSecondary(List.of(b)).getFirst());
  }

  public Map<String, ExerciseRow> findByIds(Collection<String> ids) {
    if (ids == null || ids.isEmpty()) {
      return Map.of();
    }
    List<BaseExercise> base =
        jdbcClient
            .sql(
                """
                SELECT id, name, equipment, load_mode, primary_group, primary_keys,
                       default_sets, default_reps, default_rest_sec, active
                FROM exercise
                WHERE id IN (:ids)
                """)
            .param("ids", ids)
            .query(ExerciseRepository::mapBase)
            .list();
    Map<String, ExerciseRow> map = new LinkedHashMap<>();
    for (ExerciseRow row : attachSecondary(base)) {
      map.put(row.id(), row);
    }
    return map;
  }

  public List<ExerciseRow> findAllIncludingInactive() {
    List<BaseExercise> base =
        jdbcClient
            .sql(
                """
                SELECT id, name, equipment, load_mode, primary_group, primary_keys,
                       default_sets, default_reps, default_rest_sec, active
                FROM exercise
                ORDER BY name ASC, id ASC
                """)
            .query(ExerciseRepository::mapBase)
            .list();
    return attachSecondary(base);
  }

  private List<ExerciseRow> attachSecondary(List<BaseExercise> base) {
    if (base.isEmpty()) {
      return List.of();
    }
    List<String> ids = base.stream().map(BaseExercise::id).toList();
    Map<String, List<MuscleRef>> secondaryByExercise = new HashMap<>();
    jdbcClient
        .sql(
            """
            SELECT exercise_id, muscle_group, label, map_keys
            FROM exercise_secondary_muscle
            WHERE exercise_id IN (:ids)
            ORDER BY exercise_id, position ASC
            """)
        .param("ids", ids)
        .query(
            (rs, rowNum) -> {
              String exId = rs.getString("exercise_id");
              MuscleGroup group = MuscleGroup.valueOf(rs.getString("muscle_group"));
              String label = rs.getString("label");
              List<String> keys = readTextArray(rs, "map_keys");
              secondaryByExercise
                  .computeIfAbsent(exId, k -> new ArrayList<>())
                  .add(new MuscleRef(group, label, keys));
              return null;
            })
        .list();

    List<ExerciseRow> result = new ArrayList<>(base.size());
    for (BaseExercise b : base) {
      result.add(
          new ExerciseRow(
              b.id(),
              b.name(),
              b.equipment(),
              b.loadMode(),
              new MuscleRef(b.primaryGroup(), b.primaryGroup().label(), b.primaryKeys()),
              List.copyOf(secondaryByExercise.getOrDefault(b.id(), List.of())),
              new ExerciseDefaults(b.defaultSets(), b.defaultReps(), b.defaultRestSec()),
              b.active()));
    }
    return result;
  }

  private record BaseExercise(
      String id,
      String name,
      Equipment equipment,
      LoadMode loadMode,
      MuscleGroup primaryGroup,
      List<String> primaryKeys,
      int defaultSets,
      int defaultReps,
      int defaultRestSec,
      boolean active) {}

  private static BaseExercise mapBase(ResultSet rs, int rowNum) throws SQLException {
    return new BaseExercise(
        rs.getString("id"),
        rs.getString("name"),
        Equipment.valueOf(rs.getString("equipment")),
        LoadMode.valueOf(rs.getString("load_mode")),
        MuscleGroup.valueOf(rs.getString("primary_group")),
        readTextArray(rs, "primary_keys"),
        rs.getInt("default_sets"),
        rs.getInt("default_reps"),
        rs.getInt("default_rest_sec"),
        rs.getBoolean("active"));
  }

  static List<String> readTextArray(ResultSet rs, String column) throws SQLException {
    Array array = rs.getArray(column);
    if (array == null) {
      return List.of();
    }
    Object raw = array.getArray();
    if (raw instanceof String[] strings) {
      return List.of(strings);
    }
    if (raw instanceof Object[] objs) {
      List<String> out = new ArrayList<>(objs.length);
      for (Object o : objs) {
        out.add(String.valueOf(o));
      }
      return out;
    }
    return List.of();
  }
}
