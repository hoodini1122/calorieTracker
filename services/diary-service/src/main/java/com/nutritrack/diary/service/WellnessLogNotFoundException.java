package com.nutritrack.diary.service;

import java.util.UUID;

public class WellnessLogNotFoundException extends RuntimeException {

  public WellnessLogNotFoundException(String type, UUID id) {
    super(type + " log not found: " + id);
  }
}
