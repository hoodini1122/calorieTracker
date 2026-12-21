package com.nutritrack.diary.domain;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MoodLogRepository extends JpaRepository<MoodLog, UUID> {
  List<MoodLog> findByUserIdAndDayOrderByLoggedAtDescCreatedAtDesc(UUID userId, LocalDate day);

  Optional<MoodLog> findByIdAndUserId(UUID id, UUID userId);
}
