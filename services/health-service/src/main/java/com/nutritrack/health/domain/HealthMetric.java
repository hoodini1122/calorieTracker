package com.nutritrack.health.domain;

import java.util.List;
import java.util.Locale;

public enum HealthMetric {
  STEPS(HealthRecordType.STEPS, true),
  DISTANCE_M(HealthRecordType.DISTANCE, true),
  ACTIVE_KCAL(HealthRecordType.ACTIVE_CALORIES, true),
  EXERCISE_MIN(HealthRecordType.EXERCISE_SESSION, false),
  SLEEP_MIN(HealthRecordType.SLEEP_SESSION, true),
  SLEEP_DEEP_MIN(HealthRecordType.SLEEP_SESSION, false),
  SLEEP_REM_MIN(HealthRecordType.SLEEP_SESSION, false),
  SLEEP_LIGHT_MIN(HealthRecordType.SLEEP_SESSION, false),
  SLEEP_AWAKE_MIN(HealthRecordType.SLEEP_SESSION, false),
  HR(HealthRecordType.HEART_RATE, false),
  RESTING_HR(HealthRecordType.RESTING_HEART_RATE, false),
  HRV_RMSSD(HealthRecordType.HRV_RMSSD, false),
  SPO2(HealthRecordType.OXYGEN_SATURATION, false),
  RESP_RATE(HealthRecordType.RESPIRATORY_RATE, false),
  BODY_TEMP(HealthRecordType.BODY_TEMPERATURE, false),
  BP_SYSTOLIC(HealthRecordType.BLOOD_PRESSURE, false),
  BP_DIASTOLIC(HealthRecordType.BLOOD_PRESSURE, false);

  private final HealthRecordType sourceType;
  private final boolean supportsDeviceDailyTotal;

  HealthMetric(HealthRecordType sourceType, boolean supportsDeviceDailyTotal) {
    this.sourceType = sourceType;
    this.supportsDeviceDailyTotal = supportsDeviceDailyTotal;
  }

  public HealthRecordType sourceType() {
    return sourceType;
  }

  public boolean supportsDeviceDailyTotal() {
    return supportsDeviceDailyTotal;
  }

  public static HealthMetric fromQuery(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new IllegalArgumentException("Metric name is required");
    }
    try {
      return HealthMetric.valueOf(raw.trim().toUpperCase(Locale.ROOT));
    } catch (IllegalArgumentException ex) {
      throw new IllegalArgumentException("Unknown health metric: " + raw);
    }
  }

  public static List<HealthMetric> forRecordType(HealthRecordType type) {
    return switch (type) {
      case STEPS -> List.of(STEPS);
      case DISTANCE -> List.of(DISTANCE_M);
      case ACTIVE_CALORIES -> List.of(ACTIVE_KCAL);
      case EXERCISE_SESSION -> List.of(EXERCISE_MIN);
      case SLEEP_SESSION ->
          List.of(SLEEP_MIN, SLEEP_DEEP_MIN, SLEEP_REM_MIN, SLEEP_LIGHT_MIN, SLEEP_AWAKE_MIN);
      case HEART_RATE -> List.of(HR);
      case RESTING_HEART_RATE -> List.of(RESTING_HR);
      case HRV_RMSSD -> List.of(HRV_RMSSD);
      case OXYGEN_SATURATION -> List.of(SPO2);
      case RESPIRATORY_RATE -> List.of(RESP_RATE);
      case BODY_TEMPERATURE -> List.of(BODY_TEMP);
      case BLOOD_PRESSURE -> List.of(BP_SYSTOLIC, BP_DIASTOLIC);
      case MOVEMENT -> List.of();
    };
  }

  public static HealthMetric deviceTotalMetricFor(HealthRecordType type) {
    return switch (type) {
      case STEPS -> STEPS;
      case DISTANCE -> DISTANCE_M;
      case ACTIVE_CALORIES -> ACTIVE_KCAL;
      case SLEEP_SESSION -> SLEEP_MIN;
      default -> null;
    };
  }
}
