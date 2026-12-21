package com.nutritrack.auth.client;

/** user-profile has no such account (for example, deletion completed). A refresh token for it is no longer valid. */
public class UnknownAccountException extends RuntimeException {

  public UnknownAccountException() {
    super("unknown account");
  }
}
