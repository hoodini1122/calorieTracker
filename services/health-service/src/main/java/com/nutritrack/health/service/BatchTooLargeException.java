package com.nutritrack.health.service;

public class BatchTooLargeException extends RuntimeException {
  public BatchTooLargeException(String message) {
    super(message);
  }
}
