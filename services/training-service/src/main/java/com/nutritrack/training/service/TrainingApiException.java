package com.nutritrack.training.service;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;

public class TrainingApiException extends RuntimeException {

  private final HttpStatus status;
  private final String code;
  private final Map<String, Object> extra;

  public TrainingApiException(HttpStatus status, String message) {
    this(status, null, message, Map.of());
  }

  public TrainingApiException(HttpStatus status, String code, String message) {
    this(status, code, message, Map.of());
  }

  public TrainingApiException(
      HttpStatus status, String code, String message, Map<String, Object> extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra == null ? Map.of() : extra;
  }

  public HttpStatus status() {
    return status;
  }

  public String code() {
    return code;
  }

  public Map<String, Object> toBody() {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", getMessage() != null ? getMessage() : status.getReasonPhrase());
    if (code != null) {
      body.put("code", code);
    }
    body.putAll(extra);
    return body;
  }

  public static TrainingApiException notFound(String message) {
    return new TrainingApiException(HttpStatus.NOT_FOUND, null, message);
  }

  public static TrainingApiException badRequest(String message) {
    return new TrainingApiException(HttpStatus.BAD_REQUEST, null, message);
  }

  public static TrainingApiException badRequest(String code, String message) {
    return new TrainingApiException(HttpStatus.BAD_REQUEST, code, message);
  }

  public static TrainingApiException conflict(String code, String message) {
    return new TrainingApiException(HttpStatus.CONFLICT, code, message);
  }

  public static TrainingApiException conflict(
      String code, String message, Map<String, Object> extra) {
    return new TrainingApiException(HttpStatus.CONFLICT, code, message, extra);
  }
}
