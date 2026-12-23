package com.nutritrack.training.service;

import com.nutritrack.training.domain.LoadMode;
import com.nutritrack.training.domain.MuscleGroup;
import com.nutritrack.training.domain.NumericFormat;
import com.nutritrack.training.domain.SessionStatus;
import com.nutritrack.training.persistence.ExerciseRepository;
import com.nutritrack.training.persistence.ExerciseRepository.ExerciseRow;
import com.nutritrack.training.persistence.PlanRepository;
import com.nutritrack.training.persistence.PlanRepository.PlanExerciseRow;
import com.nutritrack.training.persistence.PlanRepository.PlanWorkoutWithOwner;
import com.nutritrack.training.persistence.SessionRepository;
import com.nutritrack.training.persistence.SessionRepository.CompletedSetRecord;
import com.nutritrack.training.persistence.SessionRepository.FullSession;
import com.nutritrack.training.persistence.SessionRepository.SessionExerciseRow;
import com.nutritrack.training.persistence.SessionRepository.SessionRow;
import com.nutritrack.training.persistence.SessionRepository.SessionSetRow;
import com.nutritrack.training.persistence.UserLockRepository;
import com.nutritrack.training.web.TrainingDtos.FinishSessionRequest;
import com.nutritrack.training.web.TrainingDtos.GroupCompletedSetsDto;
import com.nutritrack.training.web.TrainingDtos.PersonalBestDto;
import com.nutritrack.training.web.TrainingDtos.PreviousSetDto;
import com.nutritrack.training.web.TrainingDtos.SessionDto;
import com.nutritrack.training.web.TrainingDtos.SessionExerciseDto;
import com.nutritrack.training.web.TrainingDtos.SessionExerciseRequest;
import com.nutritrack.training.web.TrainingDtos.SessionHistoryItemDto;
import com.nutritrack.training.web.TrainingDtos.SessionHistoryPageDto;
import com.nutritrack.training.web.TrainingDtos.SessionSetDto;
import com.nutritrack.training.web.TrainingDtos.SessionSetRequest;
import com.nutritrack.training.web.TrainingDtos.SessionSummaryDto;
import com.nutritrack.training.web.TrainingDtos.StartSessionRequest;
import com.nutritrack.training.web.TrainingDtos.UpdateSessionRequest;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SessionService {

  private static final BigDecimal MAX_KG = new BigDecimal("9999.99");
  private static final Duration MAX_SESSION_DURATION = Duration.ofHours(24);

  public record StartSessionResult(SessionDto session, boolean created) {}

  private final SessionRepository sessionRepository;
  private final PlanRepository planRepository;
  private final ExerciseRepository exerciseRepository;
  private final UserLockRepository userLockRepository;
  private final Clock clock;

  public SessionService(
      SessionRepository sessionRepository,
      PlanRepository planRepository,
      ExerciseRepository exerciseRepository,
      UserLockRepository userLockRepository,
      Clock clock) {
    this.sessionRepository = sessionRepository;
    this.planRepository = planRepository;
    this.exerciseRepository = exerciseRepository;
    this.userLockRepository = userLockRepository;
    this.clock = clock;
  }

  @Transactional
  public StartSessionResult startSession(UUID userId, StartSessionRequest req) {
    if (req.id() == null) {
      throw TrainingApiException.badRequest("Session id is required");
    }
    userLockRepository.acquireUserLock(userId);

    Optional<SessionRow> existing = sessionRepository.findHeader(req.id());
    if (existing.isPresent()) {
      if (!existing.get().userId().equals(userId)) {
        throw TrainingApiException.conflict("ID_CONFLICT", "Session id belongs to another user");
      }
      FullSession full = sessionRepository.loadFullSession(existing.get()).orElseThrow();
      return new StartSessionResult(toDto(full, userId), false);
    }

    Optional<SessionRow> active = sessionRepository.findActiveByUser(userId);
    if (active.isPresent()) {
      throw TrainingApiException.conflict(
          "ACTIVE_SESSION_EXISTS",
          "Another workout session is already in progress",
          Map.of("activeSessionId", active.get().id()));
    }

    if (req.startedAt() == null) {
      throw TrainingApiException.badRequest("startedAt is required");
    }
    if (req.localDate() == null) {
      throw TrainingApiException.badRequest("localDate is required");
    }
    LocalDate utcDate = req.startedAt().atZone(ZoneOffset.UTC).toLocalDate();
    if (Math.abs(ChronoUnit.DAYS.between(utcDate, req.localDate())) > 1) {
      throw TrainingApiException.badRequest("localDate must be within one day of startedAt in UTC");
    }

    UUID planId = null;
    UUID planWorkoutId = null;
    String planName = null;
    String name;
    List<SessionExerciseRow> exerciseRows = new ArrayList<>();
    List<SessionSetRow> setRows = new ArrayList<>();

    if (req.planWorkoutId() != null) {
      PlanWorkoutWithOwner owned =
          planRepository
              .findWorkoutForUser(req.planWorkoutId(), userId)
              .orElseThrow(() -> TrainingApiException.notFound("Plan workout not found"));
      List<PlanExerciseRow> plannedExercises =
          planRepository.findExercisesForWorkout(owned.workout().id());
      if (plannedExercises.isEmpty()) {
        throw TrainingApiException.badRequest(
            "EMPTY_WORKOUT", "Cannot start a workout with no exercises");
      }

      planId = owned.plan().id();
      planWorkoutId = owned.workout().id();
      planName = owned.plan().name();
      name = owned.workout().name();

      Set<String> catIds = new HashSet<>();
      for (PlanExerciseRow pe : plannedExercises) {
        catIds.add(pe.exerciseId());
      }
      Map<String, ExerciseRow> catalogue = exerciseRepository.findByIds(catIds);
      Map<String, List<PreviousSetDto>> previousByEx =
          loadPreviousSets(userId, catIds, req.startedAt(), null);

      for (int pos = 0; pos < plannedExercises.size(); pos++) {
        PlanExerciseRow pe = plannedExercises.get(pos);
        ExerciseRow cat = catalogue.get(pe.exerciseId());
        if (cat == null) {
          throw TrainingApiException.badRequest(
              "UNKNOWN_EXERCISE", "Unknown exercise: " + pe.exerciseId());
        }
        UUID seId = UUID.randomUUID();
        exerciseRows.add(
            new SessionExerciseRow(
                seId,
                req.id(),
                pe.exerciseId(),
                pos,
                cat.loadMode(),
                cat.primary().group(),
                pe.sets(),
                pe.reps(),
                pe.restSec()));
        List<PreviousSetDto> prev = previousByEx.getOrDefault(pe.exerciseId(), List.of());
        for (int sPos = 0; sPos < pe.sets(); sPos++) {
          BigDecimal kg;
          if (pe.targetKg() != null) {
            kg = pe.targetKg();
          } else if (sPos < prev.size()) {
            kg = prev.get(sPos).kg();
          } else if (!prev.isEmpty()) {
            kg = prev.getLast().kg();
          } else if (cat.loadMode() == LoadMode.BODYWEIGHT) {
            kg = BigDecimal.ZERO;
          } else {
            kg = null;
          }
          setRows.add(new SessionSetRow(UUID.randomUUID(), seId, sPos, kg, pe.reps(), null));
        }
      }
    } else {
      name = req.name() == null ? "" : req.name().trim();
      if (name.isEmpty() || name.length() > 80) {
        throw TrainingApiException.badRequest("Workout name must be 1 to 80 characters");
      }
    }

    Instant now = clock.instant();
    SessionRow row =
        new SessionRow(
            req.id(),
            userId,
            SessionStatus.IN_PROGRESS,
            planId,
            planWorkoutId,
            planName,
            name,
            req.localDate(),
            req.startedAt(),
            null,
            1,
            now);
    sessionRepository.insertSession(row);
    if (!exerciseRows.isEmpty()) {
      sessionRepository.replaceExercisesAndSets(req.id(), exerciseRows, setRows);
    }
    FullSession full = sessionRepository.loadFullSession(row).orElseThrow();
    return new StartSessionResult(toDto(full, userId), true);
  }

  public Optional<SessionDto> getActiveSession(UUID userId) {
    return sessionRepository
        .findActiveByUser(userId)
        .flatMap(sessionRepository::loadFullSession)
        .map(full -> toDto(full, userId));
  }

  public SessionDto getSession(UUID userId, UUID sessionId) {
    SessionRow header =
        sessionRepository
            .findHeader(sessionId)
            .filter(s -> s.userId().equals(userId))
            .filter(s -> s.status() != SessionStatus.DISCARDED)
            .orElseThrow(() -> TrainingApiException.notFound("Session not found"));
    FullSession full = sessionRepository.loadFullSession(header).orElseThrow();
    return toDto(full, userId);
  }

  @Transactional
  public SessionDto updateSession(UUID userId, UUID sessionId, UpdateSessionRequest req) {
    SessionRow header =
        sessionRepository
            .lockHeader(sessionId)
            .filter(s -> s.userId().equals(userId))
            .orElseThrow(() -> TrainingApiException.notFound("Session not found"));
    if (header.status() != SessionStatus.IN_PROGRESS) {
      throw TrainingApiException.conflict("SESSION_CLOSED", "Session is no longer in progress");
    }
    if (req.revision() == null) {
      throw TrainingApiException.badRequest("revision is required");
    }
    FullSession current = sessionRepository.loadFullSession(header).orElseThrow();
    if (req.revision() < header.revision()) {
      throw TrainingApiException.conflict(
          "STALE_REVISION",
          "Session revision is stale",
          Map.of("session", toDto(current, userId)));
    }
    if (req.revision() == header.revision()) {
      return toDto(current, userId);
    }

    ValidatedExercises validated = validateExercises(sessionId, current.exercises(), req.exercises());
    sessionRepository.replaceExercisesAndSets(sessionId, validated.exercises(), validated.sets());
    sessionRepository.updateRevision(sessionId, req.revision(), clock.instant());

    SessionRow updated = sessionRepository.findHeader(sessionId).orElseThrow();
    return toDto(sessionRepository.loadFullSession(updated).orElseThrow(), userId);
  }

  @Transactional
  public SessionDto finishSession(UUID userId, UUID sessionId, FinishSessionRequest req) {
    SessionRow header =
        sessionRepository
            .lockHeader(sessionId)
            .filter(s -> s.userId().equals(userId))
            .orElseThrow(() -> TrainingApiException.notFound("Session not found"));
    if (header.status() == SessionStatus.FINISHED) {
      FullSession stored = sessionRepository.loadFullSession(header).orElseThrow();
      return toDto(stored, userId);
    }
    if (header.status() == SessionStatus.DISCARDED) {
      throw TrainingApiException.conflict("SESSION_CLOSED", "Session has been discarded");
    }
    if (req.revision() == null) {
      throw TrainingApiException.badRequest("revision is required");
    }
    FullSession current = sessionRepository.loadFullSession(header).orElseThrow();
    if (req.revision() < header.revision()) {
      throw TrainingApiException.conflict(
          "STALE_REVISION",
          "Session revision is stale",
          Map.of("session", toDto(current, userId)));
    }
    if (req.finishedAt() == null) {
      throw TrainingApiException.badRequest("finishedAt is required");
    }
    Duration duration = Duration.between(header.startedAt(), req.finishedAt());
    if (duration.isZero() || duration.isNegative() || duration.compareTo(MAX_SESSION_DURATION) > 0) {
      throw TrainingApiException.badRequest(
          "finishedAt must be after startedAt and at most 24 hours later");
    }

    List<SessionExerciseRow> finalExercises;
    List<SessionSetRow> finalSets;
    if (req.exercises() != null) {
      ValidatedExercises validated =
          validateExercises(sessionId, current.exercises(), req.exercises());
      finalExercises = validated.exercises();
      finalSets = validated.sets();
    } else {
      finalExercises = current.exercises();
      finalSets = new ArrayList<>();
      for (SessionExerciseRow ex : current.exercises()) {
        finalSets.addAll(current.setsByExercise().getOrDefault(ex.id(), List.of()));
      }
    }

    boolean anyCompleted = finalSets.stream().anyMatch(s -> s.completedAt() != null);
    if (!anyCompleted) {
      throw TrainingApiException.badRequest(
          "NO_COMPLETED_SETS", "Complete at least one set before finishing the workout");
    }

    if (req.exercises() != null) {
      sessionRepository.replaceExercisesAndSets(sessionId, finalExercises, finalSets);
    }
    sessionRepository.markFinished(sessionId, req.revision(), req.finishedAt(), clock.instant());

    SessionRow finished = sessionRepository.findHeader(sessionId).orElseThrow();
    return toDto(sessionRepository.loadFullSession(finished).orElseThrow(), userId);
  }

  @Transactional
  public void deleteSession(UUID userId, UUID sessionId) {
    Optional<SessionRow> existing = sessionRepository.lockHeader(sessionId);
    if (existing.isEmpty()) {
      return;
    }
    if (!existing.get().userId().equals(userId)) {
      throw TrainingApiException.notFound("Session not found");
    }
    if (existing.get().status() == SessionStatus.DISCARDED) {
      return;
    }
    sessionRepository.markDiscardedAndClear(sessionId, clock.instant());
  }

  public SessionHistoryPageDto listFinishedSessions(
      UUID userId, LocalDate from, LocalDate to, int limit, String before) {
    if (limit < 1 || limit > 100) {
      throw TrainingApiException.badRequest("limit must be between 1 and 100");
    }
    if (from != null && to != null && to.isBefore(from)) {
      throw TrainingApiException.badRequest("to must be on or after from");
    }
    Cursor cursor = decodeCursor(before);
    List<FullSession> rows =
        sessionRepository.findFinishedPage(
            userId,
            from,
            to,
            cursor == null ? null : cursor.localDate(),
            cursor == null ? null : cursor.startedAt(),
            cursor == null ? null : cursor.id(),
            limit + 1);
    boolean hasMore = rows.size() > limit;
    List<FullSession> page = hasMore ? rows.subList(0, limit) : rows;
    List<SessionHistoryItemDto> items = new ArrayList<>(page.size());
    for (FullSession full : page) {
      SessionRow s = full.session();
      int completedSets = 0;
      BigDecimal volume = BigDecimal.ZERO;
      for (SessionExerciseRow ex : full.exercises()) {
        for (SessionSetRow set : full.setsByExercise().getOrDefault(ex.id(), List.of())) {
          if (set.completedAt() != null && set.kg() != null && set.reps() != null) {
            completedSets++;
            volume = volume.add(ex.loadMode().volume(set.kg(), set.reps()));
          }
        }
      }
      String firstExerciseId = full.exercises().isEmpty() ? null : full.exercises().getFirst().exerciseId();
      long durationSec =
          s.finishedAt() == null ? 0L : Math.max(0L, Duration.between(s.startedAt(), s.finishedAt()).getSeconds());
      items.add(
          new SessionHistoryItemDto(
              s.id(),
              s.name(),
              s.planName(),
              s.planWorkoutId(),
              s.localDate(),
              s.startedAt(),
              durationSec,
              completedSets,
              NumericFormat.clean(volume),
              firstExerciseId));
    }
    String nextBefore = null;
    if (hasMore && !page.isEmpty()) {
      SessionRow last = page.getLast().session();
      nextBefore = encodeCursor(last.localDate(), last.startedAt(), last.id());
    }
    return new SessionHistoryPageDto(items, nextBefore);
  }

  private record ValidatedExercises(
      List<SessionExerciseRow> exercises, List<SessionSetRow> sets) {}

  private ValidatedExercises validateExercises(
      UUID sessionId,
      List<SessionExerciseRow> storedExercises,
      List<SessionExerciseRequest> reqExercises) {
    if (reqExercises == null) {
      throw TrainingApiException.badRequest("exercises is required");
    }
    if (reqExercises.size() > 50) {
      throw TrainingApiException.badRequest("At most 50 exercises are allowed per session");
    }

    Map<UUID, SessionExerciseRow> storedById = new HashMap<>();
    for (SessionExerciseRow ex : storedExercises) {
      storedById.put(ex.id(), ex);
    }

    Set<UUID> seenExIds = new HashSet<>();
    Set<UUID> seenSetIds = new HashSet<>();
    Set<String> newCatalogueIds = new HashSet<>();

    for (SessionExerciseRequest er : reqExercises) {
      if (er == null) {
        throw TrainingApiException.badRequest("Session exercise must not be null");
      }
      if (er.id() == null) {
        throw TrainingApiException.badRequest("Session exercise id is required");
      }
      if (!seenExIds.add(er.id())) {
        throw TrainingApiException.badRequest("Duplicate session exercise id");
      }
      SessionExerciseRow existing = storedById.get(er.id());
      if (existing == null) {
        if (er.exerciseId() == null || er.exerciseId().isBlank()) {
          throw TrainingApiException.badRequest("UNKNOWN_EXERCISE", "exerciseId is required");
        }
        newCatalogueIds.add(er.exerciseId());
      }
      List<SessionSetRequest> sets = er.sets() == null ? List.of() : er.sets();
      if (sets.size() > 50) {
        throw TrainingApiException.badRequest("At most 50 sets are allowed per exercise");
      }
      for (SessionSetRequest sr : sets) {
        if (sr == null) {
          throw TrainingApiException.badRequest("Set must not be null");
        }
        if (sr.id() == null) {
          throw TrainingApiException.badRequest("Set id is required");
        }
        if (!seenSetIds.add(sr.id())) {
          throw TrainingApiException.badRequest("Duplicate set id");
        }
      }
    }

    Map<String, ExerciseRow> catalogue = exerciseRepository.findByIds(newCatalogueIds);
    for (String catId : newCatalogueIds) {
      if (!catalogue.containsKey(catId)) {
        throw TrainingApiException.badRequest("UNKNOWN_EXERCISE", "Unknown exercise: " + catId);
      }
    }

    if (sessionRepository.anySessionExerciseIdBelongsToOtherSession(seenExIds, sessionId)) {
      throw TrainingApiException.conflict(
          "ID_CONFLICT", "Session exercise id belongs to another session");
    }
    if (sessionRepository.anySessionSetIdBelongsToOtherSession(seenSetIds, sessionId)) {
      throw TrainingApiException.conflict("ID_CONFLICT", "Set id belongs to another session");
    }

    List<SessionExerciseRow> exerciseRows = new ArrayList<>(reqExercises.size());
    List<SessionSetRow> setRows = new ArrayList<>();

    for (int pos = 0; pos < reqExercises.size(); pos++) {
      SessionExerciseRequest er = reqExercises.get(pos);
      SessionExerciseRow existing = storedById.get(er.id());
      SessionExerciseRow row;
      if (existing != null) {
        row =
            new SessionExerciseRow(
                existing.id(),
                sessionId,
                existing.exerciseId(),
                pos,
                existing.loadMode(),
                existing.primaryGroup(),
                existing.plannedSets(),
                existing.plannedReps(),
                existing.restSec());
      } else {
        ExerciseRow cat = catalogue.get(er.exerciseId());
        int restSec =
            er.restSec() != null && er.restSec() >= 0 && er.restSec() <= 900
                ? er.restSec()
                : cat.defaults().restSec();
        row =
            new SessionExerciseRow(
                er.id(),
                sessionId,
                cat.id(),
                pos,
                cat.loadMode(),
                cat.primary().group(),
                0,
                null,
                restSec);
      }
      exerciseRows.add(row);

      List<SessionSetRequest> sets = er.sets() == null ? List.of() : er.sets();
      for (int sPos = 0; sPos < sets.size(); sPos++) {
        SessionSetRequest sr = sets.get(sPos);
        BigDecimal kg = sr.kg();
        Integer reps = sr.reps();
        if (kg != null) {
          if (kg.compareTo(BigDecimal.ZERO) < 0
              || kg.compareTo(MAX_KG) > 0
              || !NumericFormat.hasAtMostTwoDecimals(kg)) {
            throw TrainingApiException.badRequest(
                "kg must be between 0 and 9999.99 with at most 2 decimals");
          }
        }
        if (reps != null && (reps < 0 || reps > 999)) {
          throw TrainingApiException.badRequest("reps must be between 0 and 999");
        }
        if (sr.completedAt() != null) {
          if (kg == null && row.loadMode() == LoadMode.BODYWEIGHT) {
            kg = BigDecimal.ZERO;
          }
          if (kg == null || reps == null || reps < 1) {
            throw TrainingApiException.badRequest(
                "INCOMPLETE_SET", "A completed set requires kg and reps >= 1");
          }
        }
        setRows.add(new SessionSetRow(sr.id(), row.id(), sPos, kg, reps, sr.completedAt()));
      }
    }

    return new ValidatedExercises(exerciseRows, setRows);
  }

  private SessionDto toDto(FullSession full, UUID userId) {
    SessionRow s = full.session();
    Set<String> exIds = new HashSet<>();
    for (SessionExerciseRow ex : full.exercises()) {
      exIds.add(ex.exerciseId());
    }
    List<CompletedSetRecord> earlierSets =
        sessionRepository.findCompletedSetsBefore(userId, exIds, s.startedAt(), s.id());
    Map<String, List<PreviousSetDto>> previousByEx = extractPreviousSets(earlierSets);

    List<SessionExerciseDto> exDtos = new ArrayList<>(full.exercises().size());
    for (SessionExerciseRow ex : full.exercises()) {
      List<SessionSetDto> sets =
          full.setsByExercise().getOrDefault(ex.id(), List.of()).stream()
              .map(
                  set ->
                      new SessionSetDto(
                          set.id(),
                          NumericFormat.clean(set.kg()),
                          set.reps(),
                          set.completedAt()))
              .toList();
      exDtos.add(
          new SessionExerciseDto(
              ex.id(),
              ex.exerciseId(),
              ex.loadMode(),
              ex.primaryGroup(),
              ex.plannedSets(),
              ex.plannedReps(),
              ex.restSec(),
              sets,
              previousByEx.getOrDefault(ex.exerciseId(), List.of())));
    }

    SessionSummaryDto summary =
        s.status() == SessionStatus.FINISHED ? computeSummary(full, earlierSets) : null;

    return new SessionDto(
        s.id(),
        s.status(),
        s.revision(),
        s.planId(),
        s.planWorkoutId(),
        s.planName(),
        s.name(),
        s.localDate(),
        s.startedAt(),
        s.finishedAt(),
        exDtos,
        summary);
  }

  private SessionSummaryDto computeSummary(FullSession full, List<CompletedSetRecord> earlierSets) {
    SessionRow s = full.session();
    long durationSec =
        s.finishedAt() == null
            ? 0L
            : Math.max(0L, Duration.between(s.startedAt(), s.finishedAt()).getSeconds());

    Map<String, CompletedSetRecord> earlierBestByEx = new HashMap<>();
    for (CompletedSetRecord r : earlierSets) {
      CompletedSetRecord prev = earlierBestByEx.get(r.exerciseId());
      if (prev == null || TrainingCalculations.compareBest(r, prev) > 0) {
        earlierBestByEx.put(r.exerciseId(), r);
      }
    }

    int completedSets = 0;
    int plannedSets = 0;
    BigDecimal volume = BigDecimal.ZERO;
    Map<MuscleGroup, Integer> setsByGroup = new EnumMap<>(MuscleGroup.class);
    Map<String, SessionSetRow> currentTopByEx = new LinkedHashMap<>();

    for (SessionExerciseRow ex : full.exercises()) {
      plannedSets += ex.plannedSets();
      for (SessionSetRow set : full.setsByExercise().getOrDefault(ex.id(), List.of())) {
        if (set.completedAt() == null || set.kg() == null || set.reps() == null) {
          continue;
        }
        completedSets++;
        volume = volume.add(ex.loadMode().volume(set.kg(), set.reps()));
        setsByGroup.merge(ex.primaryGroup(), 1, Integer::sum);

        SessionSetRow top = currentTopByEx.get(ex.exerciseId());
        if (top == null || isBetterSet(set, top)) {
          currentTopByEx.put(ex.exerciseId(), set);
        }
      }
    }

    List<GroupCompletedSetsDto> groupDtos =
        setsByGroup.entrySet().stream()
            .filter(e -> e.getValue() > 0)
            .sorted(
                Comparator.<Map.Entry<MuscleGroup, Integer>>comparingInt(Map.Entry::getValue)
                    .reversed()
                    .thenComparingInt(e -> e.getKey().ordinal()))
            .map(e -> new GroupCompletedSetsDto(e.getKey(), e.getValue()))
            .toList();

    List<PersonalBestDto> personalBests = new ArrayList<>();
    for (Map.Entry<String, SessionSetRow> entry : currentTopByEx.entrySet()) {
      String exId = entry.getKey();
      CompletedSetRecord earlier = earlierBestByEx.get(exId);
      if (earlier == null) {
        // First session with an exercise is a starting point, not a best.
        continue;
      }
      SessionSetRow top = entry.getValue();
      if (TrainingCalculations.beats(top.kg(), top.reps(), earlier.kg(), earlier.reps())) {
        personalBests.add(
            new PersonalBestDto(
                exId,
                NumericFormat.clean(top.kg()),
                top.reps(),
                NumericFormat.clean(earlier.kg()),
                earlier.reps()));
      }
    }

    return new SessionSummaryDto(
        durationSec,
        completedSets,
        plannedSets,
        NumericFormat.clean(volume),
        groupDtos,
        personalBests);
  }

  private static boolean isBetterSet(SessionSetRow candidate, SessionSetRow current) {
    int kgCmp = candidate.kg().compareTo(current.kg());
    if (kgCmp != 0) {
      return kgCmp > 0;
    }
    int repsCmp = Integer.compare(candidate.reps(), current.reps());
    if (repsCmp != 0) {
      return repsCmp > 0;
    }
    return candidate.completedAt().isBefore(current.completedAt());
  }

  private Map<String, List<PreviousSetDto>> loadPreviousSets(
      UUID userId, Set<String> exerciseIds, Instant beforeStartedAt, UUID beforeSessionId) {
    return extractPreviousSets(
        sessionRepository.findCompletedSetsBefore(
            userId, exerciseIds, beforeStartedAt, beforeSessionId));
  }

  /**
   * Expects {@code earlierSets} ordered by {@code started_at DESC, id DESC, ex.position ASC, set.position ASC}. Picks
   * the latest session per exercise and returns its completed sets in order.
   */
  private static Map<String, List<PreviousSetDto>> extractPreviousSets(
      List<CompletedSetRecord> earlierSets) {
    Map<String, UUID> latestSessionByEx = new HashMap<>();
    Map<String, List<PreviousSetDto>> result = new HashMap<>();
    for (CompletedSetRecord r : earlierSets) {
      UUID chosen = latestSessionByEx.computeIfAbsent(r.exerciseId(), k -> r.sessionId());
      if (chosen.equals(r.sessionId())) {
        result
            .computeIfAbsent(r.exerciseId(), k -> new ArrayList<>())
            .add(new PreviousSetDto(NumericFormat.clean(r.kg()), r.reps()));
      }
    }
    return result;
  }

  private record Cursor(LocalDate localDate, Instant startedAt, UUID id) {}

  private static String encodeCursor(LocalDate localDate, Instant startedAt, UUID id) {
    String raw = localDate + "|" + startedAt + "|" + id;
    return Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
  }

  private static Cursor decodeCursor(String before) {
    if (before == null || before.isBlank()) {
      return null;
    }
    try {
      String raw = new String(Base64.getUrlDecoder().decode(before), StandardCharsets.UTF_8);
      String[] parts = raw.split("\\|", -1);
      if (parts.length != 3) {
        throw TrainingApiException.badRequest("Invalid cursor");
      }
      return new Cursor(
          LocalDate.parse(parts[0]), Instant.parse(parts[1]), UUID.fromString(parts[2]));
    } catch (IllegalArgumentException | DateTimeParseException ex) {
      throw TrainingApiException.badRequest("Invalid cursor");
    }
  }
}
