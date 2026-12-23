package com.nutritrack.training.web;

import com.nutritrack.training.domain.Equipment;
import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.service.ExerciseService;
import com.nutritrack.training.service.TrainingApiException;
import com.nutritrack.training.web.TrainingDtos.ExerciseDto;
import com.nutritrack.training.web.TrainingDtos.ExerciseHistoryDto;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/training/exercises")
public class ExerciseController {

  private final ExerciseService exerciseService;

  public ExerciseController(ExerciseService exerciseService) {
    this.exerciseService = exerciseService;
  }

  @GetMapping
  public List<ExerciseDto> list(
      @RequestParam(value = "group", required = false) List<String> groups,
      @RequestParam(value = "equipment", required = false) List<String> equipments,
      @RequestParam(value = "q", required = false) String query) {
    return exerciseService.listExercises(
        parseEnumList(groups, MuscleGroup.class, "group"),
        parseEnumList(equipments, Equipment.class, "equipment"),
        query);
  }

  @GetMapping("/{id}")
  public ExerciseDto get(@PathVariable("id") String id) {
    return exerciseService.getExercise(id);
  }

  @GetMapping("/{id}/history")
  public ExerciseHistoryDto history(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("id") String id,
      @RequestParam("from") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam("to") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
    UUID userId = JwtUser.requireUserId(jwt);
    return exerciseService.getHistory(userId, id, from, to);
  }

  private static <E extends Enum<E>> List<E> parseEnumList(
      List<String> rawValues, Class<E> enumType, String paramName) {
    if (rawValues == null || rawValues.isEmpty()) {
      return List.of();
    }
    List<E> result = new ArrayList<>();
    for (String entry : rawValues) {
      if (entry == null) {
        continue;
      }
      for (String token : entry.split(",")) {
        String trimmed = token.trim();
        if (trimmed.isEmpty()) {
          continue;
        }
        try {
          result.add(Enum.valueOf(enumType, trimmed.toUpperCase()));
        } catch (IllegalArgumentException ex) {
          throw TrainingApiException.badRequest("Invalid " + paramName + ": " + trimmed);
        }
      }
    }
    return result;
  }
}
