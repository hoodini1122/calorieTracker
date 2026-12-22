package com.nutritrack.diary.domain;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SleepLogRepository extends JpaRepository<SleepLog, UUID> {
  List<SleepLog> findByUserIdAndWakeDateOrderByEndedAtDescCreatedAtDesc(
      UUID userId, LocalDate wakeDate);

  List<SleepLog> findByUserIdAndWakeDateBetweenOrderByWakeDateAscEndedAtDescCreatedAtDesc(
      UUID userId, LocalDate from, LocalDate to);

  Optional<SleepLog> findByIdAndUserId(UUID id, UUID userId);

  Optional<SleepLog> findByUserIdAndSourceAndSourceId(
      UUID userId, WellnessSource source, String sourceId);
}
