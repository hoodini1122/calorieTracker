package com.nutritrack.user.web;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Maps a sign-in against a locked account to 409 with a stable code, for the auth service to translate. */
@RestControllerAdvice
public class AccountDeletionPendingHandler {

  public static final String CODE = "ACCOUNT_DELETION_PENDING";

  @ExceptionHandler(AccountDeletionPending.class)
  public ResponseEntity<Map<String, String>> handle(AccountDeletionPending ex) {
    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("code", CODE));
  }

  /** Thrown by sign-in when the account is being deleted. */
  public static final class AccountDeletionPending extends RuntimeException {
    public AccountDeletionPending() {
      super(CODE);
    }
  }
}
