package com.nutritrack.diary.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "activity_log")
public class ActivityLog {

  @Id private UUID id;

  @Column(name = "user_id", nullable = false)
  private UUID userId;

  @Column(name = "steps", nullable = false)
  private int steps;

  @Column(name = "active_minutes")
  private Integer activeMinutes;

  @Column(name = "logged_at", nullable = false)
  private Instant loggedAt;

  @Column(name = "\"day\"", nullable = false)
  private LocalDate day;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Enumerated(EnumType.STRING)
  @Column(name = "source", nullable = false, length = 32)
  private WellnessSource source = WellnessSource.MANUAL;

  @Column(name = "source_id", columnDefinition = "TEXT")
  private String sourceId;

  public UUID getId() {
    return id;
  }

  public void setId(UUID id) {
    this.id = id;
  }

  public UUID getUserId() {
    return userId;
  }

  public void setUserId(UUID userId) {
    this.userId = userId;
  }

  public int getSteps() {
    return steps;
  }

  public void setSteps(int steps) {
    this.steps = steps;
  }

  public Integer getActiveMinutes() {
    return activeMinutes;
  }

  public void setActiveMinutes(Integer activeMinutes) {
    this.activeMinutes = activeMinutes;
  }

  public Instant getLoggedAt() {
    return loggedAt;
  }

  public void setLoggedAt(Instant loggedAt) {
    this.loggedAt = loggedAt;
  }

  public LocalDate getDay() {
    return day;
  }

  public void setDay(LocalDate day) {
    this.day = day;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(Instant createdAt) {
    this.createdAt = createdAt;
  }

  public WellnessSource getSource() {
    return source;
  }

  public void setSource(WellnessSource source) {
    this.source = source;
  }

  public String getSourceId() {
    return sourceId;
  }

  public void setSourceId(String sourceId) {
    this.sourceId = sourceId;
  }
}
