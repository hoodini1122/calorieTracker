package com.nutritrack.training.service;

import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.NumericFormat;
import com.nutritrack.training.persistence.ExerciseRepository;
import com.nutritrack.training.persistence.ExerciseRepository.ExerciseRow;
import com.nutritrack.training.persistence.PlanRepository;
import com.nutritrack.training.persistence.PlanRepository.FullPlan;
import com.nutritrack.training.persistence.PlanRepository.PlanExerciseRow;
import com.nutritrack.training.persistence.PlanRepository.PlanWorkoutRow;
import com.nutritrack.training.persistence.SessionRepository;
import com.nutritrack.training.persistence.SessionRepository.FullSession;
import com.nutritrack.training.persistence.SessionRepository.SessionExerciseRow;
import com.nutritrack.training.persistence.SessionRepository.SessionRow;
import com.nutritrack.training.persistence.SessionRepository.SessionSetRow;
import com.nutritrack.training.web.TrainingDtos.CoverageDto;
import com.nutritrack.training.web.TrainingDtos.CoverageGroupDto;
import com.nutritrack.training.web.TrainingDtos.WeekSummaryDto;
import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class WeekCoverageService {

  private final PlanRepository planRepository;
  private final ExerciseRepository exerciseRepository;
  private final SessionRepository sessionRepository;

  public WeekCoverageService(
      PlanRepository planRepository,
      ExerciseRepository exerciseRepository,
      SessionRepository sessionRepository) {
    this.planRepository = planRepository;
    this.exerciseRepository = exerciseRepository;
    this.sessionRepository = sessionRepository;
  }

  public List<WeekSummaryDto> getWeeks(UUID userId, LocalDate to, int count) {
    if (to == null) {
      throw TrainingApiException.badRequest("to is required");
    }
    if (count < 1 || count > 53) {
      throw TrainingApiException.badRequest("count must be between 1 and 53");
    }
    LocalDate lastWeekStart = TrainingCalculations.mondayOf(to);
    LocalDate firstWeekStart = lastWeekStart.minusWeeks(count - 1L);
    LocalDate lastWeekEnd = lastWeekStart.plusDays(6);

    Optional<FullPlan> activePlan = planRepository.findActiveByUser(userId);
    Set<UUID> activeWorkoutIds = new HashSet<>();
    if (activePlan.isPresent()) {
      for (PlanWorkoutRow w : activePlan.get().workouts()) {
        activeWorkoutIds.add(w.id());
      }
    }

    List<FullSession> sessions =
        sessionRepository.findFinishedInDateRange(userId, firstWeekStart, lastWeekEnd);

    List<WeekSummaryDto> result = new ArrayList<>(count);
    for (int i = 0; i < count; i++) {
      LocalDate weekStart = firstWeekStart.plusWeeks(i);
      LocalDate weekEnd = weekStart.plusDays(6);

      int plannedWorkouts = 0;
      if (activePlan.isPresent()) {
        FullPlan plan = activePlan.get();
        for (PlanWorkoutRow w : plan.workouts()) {
          if (TrainingCalculations.workoutRunsInWeek(plan.plan(), weekStart, w.dayOfWeek())) {
            plannedWorkouts++;
          }
        }
      }

      int completedWorkouts = 0;
      Set<UUID> completedPlannedWorkoutIds = new HashSet<>();
      long durationSec = 0L;
      int completedSets = 0;
      BigDecimal volumeKg = BigDecimal.ZERO;
      Set<LocalDate> completedDates = new TreeSet<>();

      for (FullSession full : sessions) {
        SessionRow s = full.session();
        if (s.localDate().isBefore(weekStart) || s.localDate().isAfter(weekEnd)) {
          continue;
        }
        completedWorkouts++;
        completedDates.add(s.localDate());
        if (s.planWorkoutId() != null && activeWorkoutIds.contains(s.planWorkoutId())) {
          completedPlannedWorkoutIds.add(s.planWorkoutId());
        }
        if (s.finishedAt() != null) {
          durationSec += Math.max(0L, Duration.between(s.startedAt(), s.finishedAt()).getSeconds());
        }
        for (SessionExerciseRow ex : full.exercises()) {
          for (SessionSetRow set : full.setsByExercise().getOrDefault(ex.id(), List.of())) {
            if (set.completedAt() != null && set.kg() != null && set.reps() != null) {
              completedSets++;
              volumeKg = volumeKg.add(ex.loadMode().volume(set.kg(), set.reps()));
            }
          }
        }
      }

      result.add(
          new WeekSummaryDto(
              weekStart,
              weekEnd,
              completedWorkouts,
              completedPlannedWorkoutIds.size(),
              plannedWorkouts,
              durationSec,
              completedSets,
              NumericFormat.clean(volumeKg),
              List.copyOf(completedDates)));
    }
    return result;
  }

  public CoverageDto getCoverage(UUID userId, LocalDate weekStart) {
    if (weekStart == null) {
      throw TrainingApiException.badRequest("weekStart is required");
    }
    if (weekStart.getDayOfWeek() != DayOfWeek.MONDAY) {
      throw TrainingApiException.badRequest("weekStart must be a Monday");
    }
    LocalDate weekEnd = weekStart.plusDays(6);

    Map<MuscleGroup, Integer> plannedByGroup = new EnumMap<>(MuscleGroup.class);
    int plannedTotal = 0;
    UUID planId = null;

    Optional<FullPlan> activePlan = planRepository.findActiveByUser(userId);
    if (activePlan.isPresent()) {
      FullPlan plan = activePlan.get();
      planId = plan.plan().id();

      Set<String> catIds = new HashSet<>();
      for (PlanWorkoutRow w : plan.workouts()) {
        if (!TrainingCalculations.workoutRunsInWeek(plan.plan(), weekStart, w.dayOfWeek())) {
          continue;
        }
        for (PlanExerciseRow ex : plan.exercisesByWorkout().getOrDefault(w.id(), List.of())) {
          catIds.add(ex.exerciseId());
        }
      }
      Map<String, ExerciseRow> catalogue = exerciseRepository.findByIds(catIds);
      for (PlanWorkoutRow w : plan.workouts()) {
        if (!TrainingCalculations.workoutRunsInWeek(plan.plan(), weekStart, w.dayOfWeek())) {
          continue;
        }
        for (PlanExerciseRow ex : plan.exercisesByWorkout().getOrDefault(w.id(), List.of())) {
          ExerciseRow cat = catalogue.get(ex.exerciseId());
          if (cat != null) {
            plannedByGroup.merge(cat.primary().group(), ex.sets(), Integer::sum);
            plannedTotal += ex.sets();
          }
        }
      }
    }

    Map<MuscleGroup, Integer> completedByGroup = new EnumMap<>(MuscleGroup.class);
    int completedTotal = 0;
    List<FullSession> sessions =
        sessionRepository.findFinishedInDateRange(userId, weekStart, weekEnd);
    for (FullSession full : sessions) {
      for (SessionExerciseRow ex : full.exercises()) {
        for (SessionSetRow set : full.setsByExercise().getOrDefault(ex.id(), List.of())) {
          if (set.completedAt() != null && set.kg() != null && set.reps() != null) {
            completedByGroup.merge(ex.primaryGroup(), 1, Integer::sum);
            completedTotal++;
          }
        }
      }
    }

    List<CoverageGroupDto> groups = new ArrayList<>();
    for (MuscleGroup g : MuscleGroup.values()) {
      int p = plannedByGroup.getOrDefault(g, 0);
      int c = completedByGroup.getOrDefault(g, 0);
      if (p > 0 || c > 0) {
        groups.add(new CoverageGroupDto(g, p, c));
      }
    }
    groups.sort(
        Comparator.comparingInt(CoverageGroupDto::plannedSets)
            .reversed()
            .thenComparing(Comparator.comparingInt(CoverageGroupDto::completedSets).reversed())
            .thenComparingInt(dto -> dto.group().ordinal()));

    return new CoverageDto(weekStart, planId, plannedTotal, completedTotal, groups);
  }
}
