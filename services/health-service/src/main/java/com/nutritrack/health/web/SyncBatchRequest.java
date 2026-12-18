package com.nutritrack.health.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record SyncBatchRequest(
    UUID batchId,
    @NotBlank String zone,
    List<@NotNull @Valid UpsertItem> upserts,
    List<@NotNull @NotBlank @Size(max = 64) String> deletions,
    List<@NotNull @Valid DailyTotalItem> dailyTotals) {

  public SyncBatchRequest(
      UUID batchId, String zone, List<UpsertItem> upserts, List<String> deletions) {
    this(batchId, zone, upserts, deletions, null);
  }

  public record UpsertItem(
      @NotBlank @Size(max = 64) String id,
      @NotNull Instant lastModified,
      @NotBlank @Size(max = 255) String dataOrigin,
      @NotNull Instant start,
      @NotNull Instant end,
      Integer startOffsetSec,
      Integer endOffsetSec,
      BigDecimal value,
      BigDecimal value2,
      Short subtype,
      Short location,
      @Size(max = 200) String title,
      List<@NotNull @Valid SampleItem> samples,
      List<@NotNull @Valid StageItem> stages) {}

  public record SampleItem(@NotNull Instant t, @NotNull Integer bpm) {}

  public record StageItem(@NotNull Instant start, @NotNull Instant end, @NotNull Short stage) {}

  public record DailyTotalItem(
      @NotNull LocalDate date, @NotNull @DecimalMin("0") BigDecimal value) {}
}
