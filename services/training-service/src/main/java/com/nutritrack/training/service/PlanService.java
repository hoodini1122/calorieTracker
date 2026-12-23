package com.nutritrack.training.service;

import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.NumericFormat;
import com.nutritrack.training.persistence.ExerciseRepository;
import com.nutritrack.training.persistence.ExerciseRepository.ExerciseRow;
import com.nutritrack.training.persistence.PlanRepository;
import com.nutritrack.training.persistence.PlanRepository.FullPlan;
import com.nutritrack.training.persistence.PlanRepository.PlanExerciseRow;
import com.nutritrack.training.persistence.PlanRepository.PlanRow;
import com.nutritrack.training.persistence.PlanRepository.PlanWorkoutRow;
import com.nutritrack.training.persistence.UserLockRepository;
import com.nutritrack.training.web.TrainingDtos.PlanDto;
import com.nutritrack.training.web.TrainingDtos.PlanExerciseDto;
import com.nutritrack.training.web.TrainingDtos.PlanExerciseRequest;
import com.nutritrack.training.web.TrainingDtos.PlanSaveRequest;
import com.nutritrack.training.web.TrainingDtos.PlanSummaryDto;
import com.nutritrack.training.web.TrainingDtos.PlanWorkoutDto;
import com.nutritrack.training.web.TrainingDtos.PlanWorkoutRequest;
import com.nutritrack.training.web.TrainingDtos.PlannedGroupSetsDto;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PlanService {

  private static final BigDecimal MAX_KG = new BigDecimal("9999.99");

  public record SavePlanResult(PlanDto plan, boolean created) {}

  private final PlanRepository planRepository;
  private final ExerciseRepository exerciseRepository;
  private final UserLockRepository userLockRepository;
  private final Clock clock;

  public PlanService(
      PlanRepository planRepository,
      ExerciseRepository exerciseRepository,
      UserLockRepository userLockRepository,
      Clock clock) {
    this.planRepository = planRepository;
    this.exerciseRepository = exerciseRepository;
    this.userLockRepository = userLockRepository;
    this.clock = clock;
  }

  public List<PlanDto> listPlans(UUID userId) {
    List<FullPlan> plans = planRepository.findAllByUser(userId);
    Map<String, ExerciseRow> exercises = loadExercisesForPlans(plans);
    return plans.stream().map(p -> toDto(p, exercises)).toList();
  }

  public PlanDto getPlan(UUID userId, UUID planId) {
    FullPlan plan =
        planRepository
            .findFullPlan(planId)
            .filter(p -> p.plan().userId().equals(userId))
            .orElseThrow(() -> TrainingApiException.notFound("Plan not found"));
    Map<String, ExerciseRow> exercises = loadExercisesForPlans(List.of(plan));
    return toDto(plan, exercises);
  }

  @Transactional
  public SavePlanResult createPlan(UUID userId, PlanSaveRequest req) {
    if (req.id() == null) {
      throw TrainingApiException.badRequest("Plan id is required");
    }
    userLockRepository.acquireUserLock(userId);

    Optional<PlanRow> existing = planRepository.findPlanHeader(req.id());
    if (existing.isPresent()) {
      if (!existing.get().userId().equals(userId)) {
        throw TrainingApiException.conflict("ID_CONFLICT", "Plan id belongs to another user");
      }
      FullPlan full = planRepository.findFullPlan(req.id()).orElseThrow();
      return new SavePlanResult(toDto(full, loadExercisesForPlans(List.of(full))), false);
    }

    ValidatedPlan validated = validateAndBuild(req.id(), req, null);
    boolean active = !planRepository.userHasAnyPlan(userId);
    Instant now = clock.instant();
    PlanRow row =
        new PlanRow(
            req.id(),
            userId,
            validated.name(),
            req.startDate(),
            req.durationWeeks(),
            active,
            1,
            req.saveId(),
            now,
            now);
    planRepository.insertPlan(row);
    planRepository.replaceWorkouts(req.id(), validated.workouts(), validated.exercises());
    FullPlan full = planRepository.findFullPlan(req.id()).orElseThrow();
    return new SavePlanResult(toDto(full, validated.catalogue()), true);
  }

  @Transactional
  public PlanDto updatePlan(UUID userId, UUID planId, PlanSaveRequest req) {
    PlanRow existing =
        planRepository
            .lockPlanHeader(planId)
            .filter(p -> p.userId().equals(userId))
            .orElseThrow(() -> TrainingApiException.notFound("Plan not found"));

    if (req.saveId() == null) {
      throw TrainingApiException.badRequest("saveId is required");
    }
    if (req.saveId().equals(existing.lastSaveId())) {
      FullPlan full = planRepository.findFullPlan(planId).orElseThrow();
      return toDto(full, loadExercisesForPlans(List.of(full)));
    }
    if (req.version() == null || req.version() != existing.version()) {
      throw TrainingApiException.conflict(
          "STALE_VERSION", "Plan version is stale; reload and try again");
    }

    ValidatedPlan validated = validateAndBuild(planId, req, planId);
    Instant now = clock.instant();
    planRepository.updatePlanHeader(
        planId,
        validated.name(),
        req.startDate(),
        req.durationWeeks(),
        existing.version() + 1,
        req.saveId(),
        now);
    planRepository.replaceWorkouts(planId, validated.workouts(), validated.exercises());
    FullPlan full = planRepository.findFullPlan(planId).orElseThrow();
    return toDto(full, validated.catalogue());
  }

  @Transactional
  public PlanDto activatePlan(UUID userId, UUID planId) {
    userLockRepository.acquireUserLock(userId);
    planRepository
        .lockPlanHeader(planId)
        .filter(p -> p.userId().equals(userId))
        .orElseThrow(() -> TrainingApiException.notFound("Plan not found"));
    planRepository.activatePlan(userId, planId, clock.instant());
    FullPlan full = planRepository.findFullPlan(planId).orElseThrow();
    return toDto(full, loadExercisesForPlans(List.of(full)));
  }

  @Transactional
  public void deletePlan(UUID userId, UUID planId) {
    Optional<PlanRow> existing = planRepository.lockPlanHeader(planId);
    if (existing.isEmpty()) {
      return;
    }
    if (!existing.get().userId().equals(userId)) {
      throw TrainingApiException.notFound("Plan not found");
    }
    planRepository.deletePlan(planId);
  }

  private record ValidatedPlan(
      String name,
      List<PlanWorkoutRow> workouts,
      List<PlanExerciseRow> exercises,
      Map<String, ExerciseRow> catalogue) {}

  private ValidatedPlan validateAndBuild(UUID planId, PlanSaveRequest req, UUID allowedPlanId) {
    if (req.saveId() == null) {
      throw TrainingApiException.badRequest("saveId is required");
    }
    String name = req.name() == null ? "" : req.name().trim();
    if (name.isEmpty() || name.length() > 80) {
      throw TrainingApiException.badRequest("Plan name must be 1 to 80 characters");
    }
    if (req.startDate() == null) {
      throw TrainingApiException.badRequest("startDate is required");
    }
    if (req.durationWeeks() == null || req.durationWeeks() < 1 || req.durationWeeks() > 52) {
      throw TrainingApiException.badRequest("durationWeeks must be between 1 and 52");
    }
    List<PlanWorkoutRequest> workoutReqs = req.workouts();
    if (workoutReqs == null || workoutReqs.isEmpty() || workoutReqs.size() > 7) {
      throw TrainingApiException.badRequest("Plan must have between 1 and 7 workouts");
    }

    Set<Integer> seenDays = new HashSet<>();
    Set<UUID> seenWorkoutIds = new HashSet<>();
    Set<UUID> seenExerciseRowIds = new HashSet<>();
    Set<String> exerciseCatalogueIds = new HashSet<>();
    List<PlanWorkoutRow> workoutRows = new ArrayList<>();
    List<PlanExerciseRow> exerciseRows = new ArrayList<>();

    for (PlanWorkoutRequest wr : workoutReqs) {
      if (wr == null) {
        throw TrainingApiException.badRequest("Workout must not be null");
      }
      if (wr.id() == null) {
        throw TrainingApiException.badRequest("Workout id is required");
      }
      if (!seenWorkoutIds.add(wr.id())) {
        throw TrainingApiException.badRequest("Duplicate workout id in plan");
      }
      if (wr.dayOfWeek() == null || wr.dayOfWeek() < 1 || wr.dayOfWeek() > 7) {
        throw TrainingApiException.badRequest("dayOfWeek must be between 1 and 7");
      }
      if (!seenDays.add(wr.dayOfWeek())) {
        throw TrainingApiException.badRequest("At most one workout is allowed per day");
      }
      String wName = wr.name() == null ? "" : wr.name().trim();
      if (wName.isEmpty() || wName.length() > 80) {
        throw TrainingApiException.badRequest("Workout name must be 1 to 80 characters");
      }
      workoutRows.add(new PlanWorkoutRow(wr.id(), planId, wr.dayOfWeek(), wName));

      List<PlanExerciseRequest> exReqs = wr.exercises() == null ? List.of() : wr.exercises();
      if (exReqs.size() > 30) {
        throw TrainingApiException.badRequest("At most 30 exercises are allowed per workout");
      }
      for (int pos = 0; pos < exReqs.size(); pos++) {
        PlanExerciseRequest er = exReqs.get(pos);
        if (er == null) {
          throw TrainingApiException.badRequest("Plan exercise must not be null");
        }
        if (er.id() == null) {
          throw TrainingApiException.badRequest("Plan exercise id is required");
        }
        if (!seenExerciseRowIds.add(er.id())) {
          throw TrainingApiException.badRequest("Duplicate exercise entry id in plan");
        }
        if (er.exerciseId() == null || er.exerciseId().isBlank()) {
          throw TrainingApiException.badRequest("UNKNOWN_EXERCISE", "exerciseId is required");
        }
        if (er.sets() == null || er.sets() < 1 || er.sets() > 20) {
          throw TrainingApiException.badRequest("sets must be between 1 and 20");
        }
        if (er.reps() == null || er.reps() < 1 || er.reps() > 100) {
          throw TrainingApiException.badRequest("reps must be between 1 and 100");
        }
        if (er.restSec() == null || er.restSec() < 0 || er.restSec() > 900) {
          throw TrainingApiException.badRequest("restSec must be between 0 and 900");
        }
        if (er.targetKg() != null) {
          if (er.targetKg().compareTo(BigDecimal.ZERO) < 0
              || er.targetKg().compareTo(MAX_KG) > 0
              || !NumericFormat.hasAtMostTwoDecimals(er.targetKg())) {
            throw TrainingApiException.badRequest(
                "targetKg must be between 0 and 9999.99 with at most 2 decimals");
          }
        }
        exerciseCatalogueIds.add(er.exerciseId());
        exerciseRows.add(
            new PlanExerciseRow(
                er.id(),
                wr.id(),
                er.exerciseId(),
                pos,
                er.sets(),
                er.reps(),
                er.restSec(),
                er.targetKg()));
      }
    }

    Map<String, ExerciseRow> catalogue = exerciseRepository.findByIds(exerciseCatalogueIds);
    for (String exId : exerciseCatalogueIds) {
      if (!catalogue.containsKey(exId)) {
        throw TrainingApiException.badRequest("UNKNOWN_EXERCISE", "Unknown exercise: " + exId);
      }
    }

    if (planRepository.anyWorkoutIdBelongsToOtherPlan(seenWorkoutIds, allowedPlanId)) {
      throw TrainingApiException.conflict("ID_CONFLICT", "Workout id belongs to another plan");
    }
    if (planRepository.anyExerciseIdBelongsToOtherPlan(seenExerciseRowIds, allowedPlanId)) {
      throw TrainingApiException.conflict("ID_CONFLICT", "Exercise entry id belongs to another plan");
    }

    return new ValidatedPlan(name, workoutRows, exerciseRows, catalogue);
  }

  private Map<String, ExerciseRow> loadExercisesForPlans(List<FullPlan> plans) {
    Set<String> ids = new HashSet<>();
    for (FullPlan p : plans) {
      for (List<PlanExerciseRow> list : p.exercisesByWorkout().values()) {
        for (PlanExerciseRow ex : list) {
          ids.add(ex.exerciseId());
        }
      }
    }
    return exerciseRepository.findByIds(ids);
  }

  private static PlanDto toDto(FullPlan full, Map<String, ExerciseRow> catalogue) {
    PlanRow p = full.plan();
    List<PlanWorkoutDto> workoutDtos = new ArrayList<>();
    int totalExercises = 0;
    int totalSets = 0;
    Map<MuscleGroup, Integer> setsByGroup = new EnumMap<>(MuscleGroup.class);

    List<PlanWorkoutRow> sortedWorkouts = new ArrayList<>(full.workouts());
    sortedWorkouts.sort(Comparator.comparingInt(PlanWorkoutRow::dayOfWeek));

    for (PlanWorkoutRow w : sortedWorkouts) {
      List<PlanExerciseRow> exRows = full.exercisesByWorkout().getOrDefault(w.id(), List.of());
      int workoutSets = 0;
      List<PlanExerciseDto> exDtos = new ArrayList<>(exRows.size());
      for (PlanExerciseRow ex : exRows) {
        workoutSets += ex.sets();
        ExerciseRow cat = catalogue.get(ex.exerciseId());
        if (cat != null) {
          setsByGroup.merge(cat.primary().group(), ex.sets(), Integer::sum);
        }
        exDtos.add(
            new PlanExerciseDto(
                ex.id(),
                ex.exerciseId(),
                ex.sets(),
                ex.reps(),
                ex.restSec(),
                NumericFormat.clean(ex.targetKg())));
      }
      totalExercises += exRows.size();
      totalSets += workoutSets;
      workoutDtos.add(
          new PlanWorkoutDto(
              w.id(),
              w.dayOfWeek(),
              w.name(),
              exDtos,
              TrainingCalculations.estimatedMinutes(exRows),
              workoutSets));
    }

    List<PlannedGroupSetsDto> plannedByGroup =
        setsByGroup.entrySet().stream()
            .filter(e -> e.getValue() > 0)
            .sorted(
                Comparator.<Map.Entry<MuscleGroup, Integer>>comparingInt(Map.Entry::getValue)
                    .reversed()
                    .thenComparingInt(e -> e.getKey().ordinal()))
            .map(e -> new PlannedGroupSetsDto(e.getKey(), e.getValue()))
            .toList();

    PlanSummaryDto summary =
        new PlanSummaryDto(
            workoutDtos.size(),
            totalExercises,
            totalSets,
            TrainingCalculations.planEndDate(p.startDate(), p.durationWeeks()),
            plannedByGroup);

    return new PlanDto(
        p.id(),
        p.name(),
        p.startDate(),
        p.durationWeeks(),
        p.active(),
        p.version(),
        workoutDtos,
        summary);
  }
}
