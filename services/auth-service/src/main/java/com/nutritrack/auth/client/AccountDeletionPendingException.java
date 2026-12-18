package com.nutritrack.auth.client;

/** user-profile says the account is locked for deletion. Sign-in and refresh stop here, with no tokens issued. */
public class AccountDeletionPendingException extends RuntimeException {

  public static final String CODE = "ACCOUNT_DELETION_PENDING";

  public AccountDeletionPendingException() {
    super(CODE);
  }
}
