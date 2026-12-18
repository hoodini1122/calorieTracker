package com.nutritrack.health.web;

import com.nutritrack.health.service.BatchTooLargeException;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ApiExceptionHandler {

  @ExceptionHandler(IllegalArgumentException.class)
  ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException ex) {
    String message = ex.getMessage() != null ? ex.getMessage() : "Bad request";
    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", message));
  }

  @ExceptionHandler(BatchTooLargeException.class)
  ResponseEntity<Map<String, String>> payloadTooLarge(BatchTooLargeException ex) {
    String message = ex.getMessage() != null ? ex.getMessage() : "Payload too large";
    return ResponseEntity.status(HttpStatus.valueOf(413)).body(Map.of("error", message));
  }
}
