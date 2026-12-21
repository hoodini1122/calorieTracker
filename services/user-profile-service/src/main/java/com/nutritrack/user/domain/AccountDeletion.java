package com.nutritrack.user.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * The durable deletion job. It has no foreign key to app_user and no personal field: it outlives the profile, so it
 * must be worthless to a reader. See V6__account_deletion.sql.
 */
@Entity
@Table(name = "account_deletion")
public class AccountDeletion {

  @Id
  @Column(name = "user_id")
  private UUID userId;

  @Column(name = "requested_at", nullable = false)
  private Instant requestedAt;

  @Column(name = "auth_done_at")
  private Instant authDoneAt;

  @Column(name = "diary_done_at")
  private Instant diaryDoneAt;

  @Column(name = "health_done_at")
  private Instant healthDoneAt;

  @Column(name = "food_done_at")
  private Instant foodDoneAt;

  @Column(name = "sweep_after", nullable = false)
  private Instant sweepAfter;

  @Column(name = "completed_at")
  private Instant completedAt;

  @Column(nullable = false)
  private int attempts;

  @Column(name = "next_attempt_at", nullable = false)
  private Instant nextAttemptAt;

  @Column(name = "last_error")
  private String lastError;

  protected AccountDeletion() {}

  public AccountDeletion(UUID userId, Instant requestedAt, Instant sweepAfter) {
    this.userId = userId;
    this.requestedAt = requestedAt;
    this.sweepAfter = sweepAfter;
    this.nextAttemptAt = requestedAt;
  }

  public boolean dataStepsDone() {
    return authDoneAt != null && diaryDoneAt != null && healthDoneAt != null && foodDoneAt != null;
  }

  public UUID getUserId() {
    return userId;
  }

  public Instant getRequestedAt() {
    return requestedAt;
  }

  public Instant getAuthDoneAt() {
    return authDoneAt;
  }

  public void setAuthDoneAt(Instant authDoneAt) {
    this.authDoneAt = authDoneAt;
  }

  public Instant getDiaryDoneAt() {
    return diaryDoneAt;
  }

  public void setDiaryDoneAt(Instant diaryDoneAt) {
    this.diaryDoneAt = diaryDoneAt;
  }

  public Instant getHealthDoneAt() {
    return healthDoneAt;
  }

  public void setHealthDoneAt(Instant healthDoneAt) {
    this.healthDoneAt = healthDoneAt;
  }

  public Instant getFoodDoneAt() {
    return foodDoneAt;
  }

  public void setFoodDoneAt(Instant foodDoneAt) {
    this.foodDoneAt = foodDoneAt;
  }

  public Instant getSweepAfter() {
    return sweepAfter;
  }

  public Instant getCompletedAt() {
    return completedAt;
  }

  public void setCompletedAt(Instant completedAt) {
    this.completedAt = completedAt;
  }

  public int getAttempts() {
    return attempts;
  }

  public Instant getNextAttemptAt() {
    return nextAttemptAt;
  }

  public void setNextAttemptAt(Instant nextAttemptAt) {
    this.nextAttemptAt = nextAttemptAt;
  }

  public String getLastError() {
    return lastError;
  }

  public void recordFailure(String error, Instant nextAttempt) {
    this.attempts++;
    this.lastError = error;
    this.nextAttemptAt = nextAttempt;
  }

  public void clearError() {
    this.lastError = null;
  }
}
