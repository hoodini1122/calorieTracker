package com.nutritrack.health.domain;

import java.util.Locale;

public enum HealthRecordType {
  STEPS,
  DISTANCE,
  ACTIVE_CALORIES,
  EXERCISE_SESSION,
  SLEEP_SESSION,
  HEART_RATE,
  RESTING_HEART_RATE,
  HRV_RMSSD,
  OXYGEN_SATURATION,
  RESPIRATORY_RATE,
  BLOOD_PRESSURE,
  BODY_TEMPERATURE,
  MOVEMENT;

  public static HealthRecordType fromPath(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new IllegalArgumentException("Record type is required");
    }
    try {
      return HealthRecordType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
    } catch (IllegalArgumentException ex) {
      throw new IllegalArgumentException("Unknown health record type: " + raw);
    }
  }
}
