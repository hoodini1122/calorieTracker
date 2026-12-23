package com.nutritrack.training.web;

import com.nutritrack.training.domain.Equipment;
import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.SessionStatus;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class TrainingDtos {

  private TrainingDtos() {}

  // ---- Exercises ----

  public record MuscleRefDto(MuscleGroup group, String label, List<String> mapKeys) {}

  public record ExerciseDefaultsDto(int sets, int reps, int restSec) {}

  public record ExerciseDto(
      String id,
      String name,
      Equipment equipment,
      LoadMode loadMode,
      MuscleRefDto primary,
      List<MuscleRefDto> secondary,
      ExerciseDefaultsDto defaults) {}

  public record TopSetDto(BigDecimal kg, int reps) {}

  public record ExerciseBestDto(BigDecimal kg, int reps, LocalDate date, UUID sessionId) {}

  public record ExerciseHistorySessionDto(
      UUID sessionId,
      LocalDate date,
      TopSetDto topSet,
      int completedSets,
      BigDecimal volumeKg,
      boolean best) {}

  public record ExerciseHistoryDto(
      String exerciseId,
      ExerciseBestDto best,
      BigDecimal changeKg,
      List<ExerciseHistorySessionDto> sessions) {}

  // ---- Plans ----

  public record PlanExerciseRequest(
      UUID id, String exerciseId, Integer sets, Integer reps, Integer restSec, BigDecimal targetKg) {}

  public record PlanWorkoutRequest(
      UUID id, Integer dayOfWeek, String name, List<PlanExerciseRequest> exercises) {}

  public record PlanSaveRequest(
      UUID id,
      String name,
      LocalDate startDate,
      Integer durationWeeks,
      Integer version,
      UUID saveId,
      List<PlanWorkoutRequest> workouts) {}

  public record PlanExerciseDto(
      UUID id, String exerciseId, int sets, int reps, int restSec, BigDecimal targetKg) {}

  public record PlanWorkoutDto(
      UUID id,
      int dayOfWeek,
      String name,
      List<PlanExerciseDto> exercises,
      int estimatedMin,
      int setCount) {}

  public record PlannedGroupSetsDto(MuscleGroup group, int sets) {}

  public record PlanSummaryDto(
      int daysPerWeek,
      int exerciseCount,
      int setCount,
      LocalDate endDate,
      List<PlannedGroupSetsDto> plannedSetsByGroup) {}

  public record PlanDto(
      UUID id,
      String name,
      LocalDate startDate,
      int durationWeeks,
      boolean active,
      int version,
      List<PlanWorkoutDto> workouts,
      PlanSummaryDto summary) {}

  // ---- Sessions ----

  public record StartSessionRequest(
      UUID id, UUID planWorkoutId, String name, Instant startedAt, LocalDate localDate) {}

  public record SessionSetRequest(UUID id, BigDecimal kg, Integer reps, Instant completedAt) {}

  public record SessionExerciseRequest(
      UUID id, String exerciseId, Integer restSec, List<SessionSetRequest> sets) {}

  public record UpdateSessionRequest(Integer revision, List<SessionExerciseRequest> exercises) {}

  public record FinishSessionRequest(
      Integer revision, Instant finishedAt, List<SessionExerciseRequest> exercises) {}

  public record SessionSetDto(UUID id, BigDecimal kg, Integer reps, Instant completedAt) {}

  public record PreviousSetDto(BigDecimal kg, int reps) {}

  public record SessionExerciseDto(
      UUID id,
      String exerciseId,
      LoadMode loadMode,
      MuscleGroup primaryGroup,
      int plannedSets,
      Integer plannedReps,
      int restSec,
      List<SessionSetDto> sets,
      List<PreviousSetDto> previousSets) {}

  public record GroupCompletedSetsDto(MuscleGroup group, int completedSets) {}

  public record PersonalBestDto(
      String exerciseId, BigDecimal kg, int reps, BigDecimal previousKg, int previousReps) {}

  public record SessionSummaryDto(
      long durationSec,
      int completedSets,
      int plannedSets,
      BigDecimal volumeKg,
      List<GroupCompletedSetsDto> setsByGroup,
      List<PersonalBestDto> personalBests) {}

  public record SessionDto(
      UUID id,
      SessionStatus status,
      int revision,
      UUID planId,
      UUID planWorkoutId,
      String planName,
      String name,
      LocalDate localDate,
      Instant startedAt,
      Instant finishedAt,
      List<SessionExerciseDto> exercises,
      SessionSummaryDto summary) {}

  public record ActiveSessionResponse(SessionDto session) {}

  public record SessionHistoryItemDto(
      UUID id,
      String name,
      String planName,
      UUID planWorkoutId,
      LocalDate localDate,
      Instant startedAt,
      long durationSec,
      int completedSets,
      BigDecimal volumeKg,
      String firstExerciseId) {}

  public record SessionHistoryPageDto(List<SessionHistoryItemDto> items, String nextBefore) {}

  // ---- Weeks & Coverage ----

  public record WeekSummaryDto(
      LocalDate weekStart,
      LocalDate weekEnd,
      int completedWorkouts,
      int completedPlannedWorkouts,
      int plannedWorkouts,
      long durationSec,
      int completedSets,
      BigDecimal volumeKg,
      List<LocalDate> completedDates) {}

  public record CoverageGroupDto(MuscleGroup group, int plannedSets, int completedSets) {}

  public record CoverageDto(
      LocalDate weekStart,
      UUID planId,
      int plannedTotal,
      int completedTotal,
      List<CoverageGroupDto> groups) {}
}
