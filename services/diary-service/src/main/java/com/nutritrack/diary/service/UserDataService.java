package com.nutritrack.diary.service;

import com.nutritrack.diary.domain.DiaryEntryRepository;
import com.nutritrack.diary.domain.WaterIntakeRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Deletes one user's diary data for account deletion. Idempotent: a user with no rows is a no-op. Nutrient rows
 * go with their entries (ON DELETE CASCADE in the schema and cascade on the entity).
 */
@Service
public class UserDataService {

  private final DiaryEntryRepository diaryEntries;
  private final WaterIntakeRepository waterIntakes;

  public UserDataService(DiaryEntryRepository diaryEntries, WaterIntakeRepository waterIntakes) {
    this.diaryEntries = diaryEntries;
    this.waterIntakes = waterIntakes;
  }

  @Transactional
  public void deleteAllForUser(UUID userId) {
    diaryEntries.deleteByUserId(userId);
    waterIntakes.deleteByUserId(userId);
  }
}
