package com.nutritrack.diary.domain;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ActivityLogRepository extends JpaRepository<ActivityLog, UUID> {
  List<ActivityLog> findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(
      UUID userId, LocalDate day);

  Optional<ActivityLog> findByIdAndUserId(UUID id, UUID userId);

  Optional<ActivityLog> findByUserIdAndSourceAndSourceId(
      UUID userId, WellnessSource source, String sourceId);
}
