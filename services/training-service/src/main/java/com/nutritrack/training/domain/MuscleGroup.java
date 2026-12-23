package com.nutritrack.training.domain;

import java.util.List;

/**
 * Muscle groups in the canonical order defined in training-service-contract.md section 2. Declaration order is used
 * for tie-breaking in {@code plannedSetsByGroup} and weekly {@code coverage}.
 */
public enum MuscleGroup {
  CHEST("Chest", List.of("chest")),
  BACK("Back", List.of("upper", "lower", "lats", "traps")),
  SHOULDERS("Shoulders", List.of("shoulder")),
  BICEPS("Biceps", List.of("bicep")),
  TRICEPS("Triceps", List.of("tricep")),
  CORE("Core", List.of("abs", "oblique")),
  QUADS("Quads", List.of("quad")),
  GLUTES("Glutes", List.of("glute")),
  HAMSTRINGS("Hamstrings", List.of("ham")),
  CALVES("Calves", List.of("calves")),
  FOREARMS("Forearms", List.of("arm")),
  ADDUCTORS("Inner thighs", List.of("inner"));

  private final String label;
  private final List<String> mapKeys;

  MuscleGroup(String label, List<String> mapKeys) {
    this.label = label;
    this.mapKeys = mapKeys;
  }

  public String label() {
    return label;
  }

  public List<String> mapKeys() {
    return mapKeys;
  }
}
