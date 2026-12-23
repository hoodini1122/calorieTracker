package com.nutritrack.training.domain;

import java.math.BigDecimal;

/** Number and weight formatting helpers so JSON outputs never emit scientific notation (e.g. 6E+1). */
public final class NumericFormat {

  private NumericFormat() {}

  public static BigDecimal clean(BigDecimal value) {
    if (value == null) {
      return null;
    }
    BigDecimal stripped = value.stripTrailingZeros();
    if (stripped.scale() < 0) {
      return stripped.setScale(0);
    }
    return stripped;
  }

  public static boolean hasAtMostTwoDecimals(BigDecimal value) {
    return value.stripTrailingZeros().scale() <= 2;
  }
}
