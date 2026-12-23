package com.nutritrack.health.service;

import com.nutritrack.health.domain.HealthMetric;
import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.RollupRepository;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class RollupService {

  private final RollupRepository rollupRepository;

  public RollupService(RollupRepository rollupRepository) {
    this.rollupRepository = rollupRepository;
  }

  public void recompute(
      UUID userId, HealthRecordType recordType, Collection<LocalDate> affectedDates, Instant now) {
    if (affectedDates == null || affectedDates.isEmpty()) {
      return;
    }
    List<LocalDate> dates = List.copyOf(affectedDates);
    switch (recordType) {
      case STEPS ->
          rollupRepository.recomputeActivityMaxOrigin(
              userId, HealthRecordType.STEPS, HealthMetric.STEPS, dates, now);
      case DISTANCE ->
          rollupRepository.recomputeActivityMaxOrigin(
              userId, HealthRecordType.DISTANCE, HealthMetric.DISTANCE_M, dates, now);
      case ACTIVE_CALORIES ->
          rollupRepository.recomputeActivityMaxOrigin(
              userId, HealthRecordType.ACTIVE_CALORIES, HealthMetric.ACTIVE_KCAL, dates, now);
      case EXERCISE_SESSION -> rollupRepository.recomputeExercise(userId, dates, now);
      case SLEEP_SESSION -> rollupRepository.recomputeSleep(userId, dates, now);
      case HEART_RATE -> rollupRepository.recomputeHeartRate(userId, dates, now);
      case RESTING_HEART_RATE ->
          rollupRepository.recomputeVital(
              userId, HealthRecordType.RESTING_HEART_RATE, HealthMetric.RESTING_HR, false, dates, now);
      case HRV_RMSSD ->
          rollupRepository.recomputeVital(
              userId, HealthRecordType.HRV_RMSSD, HealthMetric.HRV_RMSSD, false, dates, now);
      case OXYGEN_SATURATION ->
          rollupRepository.recomputeVital(
              userId, HealthRecordType.OXYGEN_SATURATION, HealthMetric.SPO2, false, dates, now);
      case RESPIRATORY_RATE ->
          rollupRepository.recomputeVital(
              userId, HealthRecordType.RESPIRATORY_RATE, HealthMetric.RESP_RATE, false, dates, now);
      case BODY_TEMPERATURE ->
          rollupRepository.recomputeVital(
              userId, HealthRecordType.BODY_TEMPERATURE, HealthMetric.BODY_TEMP, false, dates, now);
      case BLOOD_PRESSURE -> {
        rollupRepository.recomputeVital(
            userId, HealthRecordType.BLOOD_PRESSURE, HealthMetric.BP_SYSTOLIC, false, dates, now);
        rollupRepository.recomputeVital(
            userId, HealthRecordType.BLOOD_PRESSURE, HealthMetric.BP_DIASTOLIC, true, dates, now);
      }
      case MOVEMENT -> {}
    }
  }
}
