package com.nutritrack.training;

import static org.assertj.core.api.Assertions.assertThat;

import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.NumericFormat;
import com.nutritrack.training.persistence.PlanRepository.PlanExerciseRow;
import com.nutritrack.training.persistence.PlanRepository.PlanRow;
import com.nutritrack.training.service.TrainingCalculations;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class TrainingCalculationsTest {

  @Test
  void loadModeVolumeMatchesContract() {
    assertThat(LoadMode.TOTAL.volume(new BigDecimal("60"), 8)).isEqualByComparingTo("480");
    assertThat(LoadMode.PER_HAND.volume(new BigDecimal("18"), 10)).isEqualByComparingTo("360");
    assertThat(LoadMode.BODYWEIGHT.volume(BigDecimal.ZERO, 12)).isEqualByComparingTo("0");
    assertThat(LoadMode.BODYWEIGHT.volume(new BigDecimal("10"), 8)).isEqualByComparingTo("80");
  }

  @Test
  void pushDayEstimatedMinutesRoundsTo45() {
    UUID workoutId = UUID.randomUUID();
    List<PlanExerciseRow> pushDay =
        List.of(
            new PlanExerciseRow(UUID.randomUUID(), workoutId, "bench-press", 0, 3, 8, 90, null),
            new PlanExerciseRow(
                UUID.randomUUID(), workoutId, "incline-dumbbell-press", 1, 3, 10, 90, null),
            new PlanExerciseRow(UUID.randomUUID(), workoutId, "shoulder-press", 2, 3, 10, 90, null),
            new PlanExerciseRow(UUID.randomUUID(), workoutId, "lateral-raise", 3, 3, 12, 60, null),
            new PlanExerciseRow(
                UUID.randomUUID(), workoutId, "triceps-pushdown", 4, 3, 12, 60, null));
    assertThat(TrainingCalculations.estimatedMinutes(pushDay)).isEqualTo(45);
    assertThat(TrainingCalculations.estimatedMinutes(List.of())).isZero();
  }

  @Test
  void planEndDateAndFirstWeekPartialDays() {
    // Starts Wed 2026-12-09 for 6 weeks: Monday of week 1 is 2026-12-07, ends Sun 2027-01-17.
    LocalDate start = LocalDate.of(2026, 12, 9);
    assertThat(TrainingCalculations.planEndDate(start, 6)).isEqualTo(LocalDate.of(2027, 1, 17));

    PlanRow plan =
        new PlanRow(
            UUID.randomUUID(),
            UUID.randomUUID(),
            "Test",
            start,
            6,
            true,
            1,
            UUID.randomUUID(),
            Instant.now(),
            Instant.now());
    LocalDate week1 = LocalDate.of(2026, 12, 7);
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week1, 1)).isFalse(); // Mon Dec 7
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week1, 2)).isFalse(); // Tue Dec 8
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week1, 3)).isTrue(); // Wed Dec 9
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week1, 6)).isTrue(); // Sat Dec 12

    LocalDate week6 = LocalDate.of(2027, 1, 11);
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week6, 7)).isTrue(); // Sun Jan 17
    LocalDate week7 = LocalDate.of(2027, 1, 18);
    assertThat(TrainingCalculations.workoutRunsInWeek(plan, week7, 1)).isFalse(); // Mon Jan 18
  }

  @Test
  void numericFormatAvoidsScientificNotation() {
    assertThat(NumericFormat.clean(new BigDecimal("60.00")).toString()).isEqualTo("60");
    assertThat(NumericFormat.clean(new BigDecimal("57.50")).toString()).isEqualTo("57.5");
    assertThat(NumericFormat.clean(new BigDecimal("4512.00")).toString()).isEqualTo("4512");
    assertThat(NumericFormat.clean(new BigDecimal("0.00")).toString()).isEqualTo("0");
    assertThat(NumericFormat.hasAtMostTwoDecimals(new BigDecimal("57.25"))).isTrue();
    assertThat(NumericFormat.hasAtMostTwoDecimals(new BigDecimal("57.255"))).isFalse();
  }
}
