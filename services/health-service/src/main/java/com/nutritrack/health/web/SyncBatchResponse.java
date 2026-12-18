package com.nutritrack.health.web;

import java.time.LocalDate;
import java.util.List;

public record SyncBatchResponse(
    int inserted,
    int updated,
    int skippedStale,
    int deleted,
    int deletedUnknown,
    List<RejectedItem> rejected,
    List<LocalDate> affectedDates,
    List<LocalDate> supersededDailyTotals) {

  public record RejectedItem(String id, String reason) {}
}
