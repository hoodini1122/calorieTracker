package com.nutritrack.training.service;

import com.nutritrack.training.domain.Equipment;
import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.NumericFormat;
import com.nutritrack.training.persistence.ExerciseRepository;
import com.nutritrack.training.persistence.ExerciseRepository.ExerciseRow;
import com.nutritrack.training.persistence.SessionRepository;
import com.nutritrack.training.persistence.SessionRepository.CompletedSetRecord;
import com.nutritrack.training.web.TrainingDtos.ExerciseBestDto;
import com.nutritrack.training.web.TrainingDtos.ExerciseDefaultsDto;
import com.nutritrack.training.web.TrainingDtos.ExerciseDto;
import com.nutritrack.training.web.TrainingDtos.ExerciseHistoryDto;
import com.nutritrack.training.web.TrainingDtos.ExerciseHistorySessionDto;
import com.nutritrack.training.web.TrainingDtos.MuscleRefDto;
import com.nutritrack.training.web.TrainingDtos.TopSetDto;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class ExerciseService {

  private final ExerciseRepository exerciseRepository;
  private final SessionRepository sessionRepository;

  public ExerciseService(
      ExerciseRepository exerciseRepository, SessionRepository sessionRepository) {
    this.exerciseRepository = exerciseRepository;
    this.sessionRepository = sessionRepository;
  }

  public List<ExerciseDto> listExercises(
      Collection<MuscleGroup> groups, Collection<Equipment> equipments, String query) {
    return exerciseRepository.findActive(groups, equipments, query).stream()
        .map(ExerciseService::toDto)
        .toList();
  }

  public ExerciseDto getExercise(String id) {
    ExerciseRow row =
        exerciseRepository
            .findById(id)
            .orElseThrow(() -> TrainingApiException.notFound("Exercise not found: " + id));
    return toDto(row);
  }

  public ExerciseHistoryDto getHistory(UUID userId, String exerciseId, LocalDate from, LocalDate to) {
    if (from == null || to == null) {
      throw TrainingApiException.badRequest("from and to are required");
    }
    if (to.isBefore(from)) {
      throw TrainingApiException.badRequest("to must be on or after from");
    }
    if (ChronoUnit.DAYS.between(from, to) + 1 > 366) {
      throw TrainingApiException.badRequest("Date range must be at most 366 days");
    }
    exerciseRepository
        .findById(exerciseId)
        .orElseThrow(() -> TrainingApiException.notFound("Exercise not found: " + exerciseId));

    List<CompletedSetRecord> allSets =
        sessionRepository.findAllCompletedSetsForExercise(userId, exerciseId);
    if (allSets.isEmpty()) {
      return new ExerciseHistoryDto(exerciseId, null, null, List.of());
    }

    CompletedSetRecord allTimeBest = null;
    Map<UUID, List<CompletedSetRecord>> bySession = new LinkedHashMap<>();
    for (CompletedSetRecord r : allSets) {
      if (allTimeBest == null || TrainingCalculations.compareBest(r, allTimeBest) > 0) {
        allTimeBest = r;
      }
      bySession.computeIfAbsent(r.sessionId(), k -> new ArrayList<>()).add(r);
    }

    ExerciseBestDto bestDto =
        new ExerciseBestDto(
            NumericFormat.clean(allTimeBest.kg()),
            allTimeBest.reps(),
            allTimeBest.localDate(),
            allTimeBest.sessionId());

    List<ExerciseHistorySessionDto> sessions = new ArrayList<>();
    for (Map.Entry<UUID, List<CompletedSetRecord>> entry : bySession.entrySet()) {
      List<CompletedSetRecord> sets = entry.getValue();
      CompletedSetRecord first = sets.getFirst();
      if (first.localDate().isBefore(from) || first.localDate().isAfter(to)) {
        continue;
      }
      CompletedSetRecord top = null;
      BigDecimal volume = BigDecimal.ZERO;
      for (CompletedSetRecord s : sets) {
        if (top == null || TrainingCalculations.compareBest(s, top) > 0) {
          top = s;
        }
        LoadMode mode = s.loadMode();
        volume = volume.add(mode.volume(s.kg(), s.reps()));
      }
      sessions.add(
          new ExerciseHistorySessionDto(
              first.sessionId(),
              first.localDate(),
              new TopSetDto(NumericFormat.clean(top.kg()), top.reps()),
              sets.size(),
              NumericFormat.clean(volume),
              first.sessionId().equals(allTimeBest.sessionId())));
    }

    BigDecimal changeKg = null;
    if (sessions.size() >= 2) {
      BigDecimal newest = sessions.getFirst().topSet().kg();
      BigDecimal oldest = sessions.getLast().topSet().kg();
      changeKg = NumericFormat.clean(newest.subtract(oldest));
    }

    return new ExerciseHistoryDto(exerciseId, bestDto, changeKg, sessions);
  }

  public static ExerciseDto toDto(ExerciseRow row) {
    return new ExerciseDto(
        row.id(),
        row.name(),
        row.equipment(),
        row.loadMode(),
        new MuscleRefDto(row.primary().group(), row.primary().label(), row.primary().mapKeys()),
        row.secondary().stream()
            .map(s -> new MuscleRefDto(s.group(), s.label(), s.mapKeys()))
            .toList(),
        new ExerciseDefaultsDto(
            row.defaults().sets(), row.defaults().reps(), row.defaults().restSec()));
  }
}
