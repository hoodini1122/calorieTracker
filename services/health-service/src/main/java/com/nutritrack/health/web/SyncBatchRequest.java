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
    List<@NotNull @Valid DailyTotalItem> dailyTotals,
    /**
     * When the device read its daily totals, stamped once per batch just before its aggregate
     * pass. Required when {@code dailyTotals} is non-empty; stored as the totals' capture time.
     */
    Instant totalsReadAt,
    /**
     * Resync sweep claims: records this app uploaded earlier, with the lastModified it sent. A claim removes
     * its row only if the stored lastModified still matches (see HcRecordRepository.findIdsMatchingClaims).
     */
    List<@NotNull @Valid StaleItem> staleIds) {

  public SyncBatchRequest(
      UUID batchId,
      String zone,
      List<UpsertItem> upserts,
      List<String> deletions,
      List<DailyTotalItem> dailyTotals) {
    this(batchId, zone, upserts, deletions, dailyTotals, null, null);
  }

  public SyncBatchRequest(
      UUID batchId, String zone, List<UpsertItem> upserts, List<String> deletions) {
    this(batchId, zone, upserts, deletions, null, null, null);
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

  /** A resync sweep claim: a record this app uploaded, with the lastModified it uploaded. */
  public record StaleItem(@NotBlank @Size(max = 64) String id, @NotNull Instant lastModified) {}

  /** A daily total. A null value means "no data for this day": a device row that wins over raw records. */
  public record DailyTotalItem(
      @NotNull LocalDate date, @DecimalMin("0") BigDecimal value) {}
}
