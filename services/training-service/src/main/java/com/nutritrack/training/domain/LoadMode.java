package com.nutritrack.training.domain;

import java.math.BigDecimal;

public enum LoadMode {
  TOTAL,
  PER_HAND,
  BODYWEIGHT;

  public BigDecimal volume(BigDecimal kg, int reps) {
    BigDecimal raw = kg.multiply(BigDecimal.valueOf(reps));
    return this == PER_HAND ? raw.multiply(BigDecimal.valueOf(2)) : raw;
  }
}
