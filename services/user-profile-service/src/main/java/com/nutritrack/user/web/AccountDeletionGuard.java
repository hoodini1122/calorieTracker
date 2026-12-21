package com.nutritrack.user.web;

import com.nutritrack.user.domain.AppUserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * While an account is locked for deletion, its profile endpoints answer 403. Only the deletion request itself stays
 * open, so a repeat request returns the same 202. Tokens for an account that no longer exists are not refused here;
 * the controller answers as it does for any unknown user.
 */
@Component
public class AccountDeletionGuard implements HandlerInterceptor {

  static final String PENDING_BODY = "{\"code\":\"ACCOUNT_DELETION_PENDING\"}";

  private final AppUserRepository users;

  public AccountDeletionGuard(AppUserRepository users) {
    this.users = users;
  }

  @Override
  public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
      throws Exception {
    if (HttpMethod.DELETE.matches(request.getMethod()) && "/api/users/me".equals(request.getRequestURI())) {
      return true;
    }
    Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
    if (!(authentication instanceof AbstractAuthenticationToken token) || token.getName() == null) {
      return true;
    }
    UUID userId;
    try {
      userId = UUID.fromString(token.getName());
    } catch (IllegalArgumentException ex) {
      return true;
    }
    Instant lockedAt = users.findDeletionRequestedAt(userId);
    if (lockedAt == null) {
      return true;
    }
    response.setStatus(HttpStatus.FORBIDDEN.value());
    response.setContentType("application/json");
    response.getOutputStream().write(PENDING_BODY.getBytes(StandardCharsets.UTF_8));
    return false;
  }
}
