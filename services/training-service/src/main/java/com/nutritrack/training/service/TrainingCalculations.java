package com.nutritrack.training.service;

import com.nutritrack.training.persistence.PlanRepository.PlanExerciseRow;
import com.nutritrack.training.persistence.PlanRepository.PlanRow;
import com.nutritrack.training.persistence.SessionRepository.CompletedSetRecord;
import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.List;

/** Pure formulas defined in training-service-contract.md sections 2 and 4. */
public final class TrainingCalculations {

  private TrainingCalculations() {}

  /**
   * {@code sum over exercises of (sets * (45 + restSec) + 180)} seconds, rounded to the nearest 5 minutes. Empty
   * workout gives 0.
   */
  public static int estimatedMinutes(List<PlanExerciseRow> exercises) {
    if (exercises == null || exercises.isEmpty()) {
      return 0;
    }
    long totalSeconds = 0;
    for (PlanExerciseRow ex : exercises) {
      totalSeconds += (long) ex.sets() * (45L + ex.restSec()) + 180L;
    }
    long minutes = Math.round((double) totalSeconds / 60.0 / 5.0) * 5L;
    return (int) minutes;
  }

  public static LocalDate mondayOf(LocalDate date) {
    return date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
  }

  /** The plan ends on the Sunday of week {@code durationWeeks} counting from the Monday of {@code startDate}. */
  public static LocalDate planEndDate(LocalDate startDate, int durationWeeks) {
    return mondayOf(startDate).plusWeeks(durationWeeks).minusDays(1);
  }

  /**
   * True if a workout scheduled on {@code dayOfWeek} (1=Mon..7=Sun) in the week starting {@code weekStart} falls
   * within the plan's active dates. In the plan's first week, days before {@code startDate} do not count.
   */
  public static boolean workoutRunsInWeek(PlanRow plan, LocalDate weekStart, int dayOfWeek) {
    LocalDate workoutDate = weekStart.plusDays(dayOfWeek - 1L);
    LocalDate endDate = planEndDate(plan.startDate(), plan.durationWeeks());
    return !workoutDate.isBefore(plan.startDate()) && !workoutDate.isAfter(endDate);
  }

  /** Returns true if {@code candidate} beats {@code baseline}: higher kg, or equal kg with more reps. */
  public static boolean beats(BigDecimal candidateKg, int candidateReps, BigDecimal baselineKg, int baselineReps) {
    int kgCmp = candidateKg.compareTo(baselineKg);
    if (kgCmp != 0) {
      return kgCmp > 0;
    }
    return candidateReps > baselineReps;
  }

  /**
   * Compares two completed sets for selecting the personal best: highest kg, then highest reps, then earliest
   * (startedAt, completedAt, sessionId, setId). Returns positive if {@code a} is better than {@code b}.
   */
  public static int compareBest(CompletedSetRecord a, CompletedSetRecord b) {
    int kgCmp = a.kg().compareTo(b.kg());
    if (kgCmp != 0) {
      return kgCmp;
    }
    int repsCmp = Integer.compare(a.reps(), b.reps());
    if (repsCmp != 0) {
      return repsCmp;
    }
    // Earlier wins, so smaller timestamp is better.
    int startedCmp = b.startedAt().compareTo(a.startedAt());
    if (startedCmp != 0) {
      return startedCmp;
    }
    int completedCmp = b.completedAt().compareTo(a.completedAt());
    if (completedCmp != 0) {
      return completedCmp;
    }
    int sessionCmp = b.sessionId().compareTo(a.sessionId());
    if (sessionCmp != 0) {
      return sessionCmp;
    }
    return b.setId().compareTo(a.setId());
  }
}
