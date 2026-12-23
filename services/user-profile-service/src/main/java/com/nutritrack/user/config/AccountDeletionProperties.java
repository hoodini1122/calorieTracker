package com.nutritrack.user.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Timing and downstream addresses for account deletion. Every duration is configuration, so tests drive the worker
 * without waiting. The sweep runs at requested_at + accessTokenTtl + sweepGrace.
 */
@ConfigurationProperties(prefix = "nutritrack.user.account-deletion")
public record AccountDeletionProperties(
    @DefaultValue("true") boolean enabled,
    @DefaultValue("15m") Duration accessTokenTtl,
    @DefaultValue("5m") Duration sweepGrace,
    @DefaultValue("1m") Duration initialBackoff,
    @DefaultValue("1h") Duration maxBackoff,
    @DefaultValue("24h") Duration pendingAlertAfter,
    String authUrl,
    String diaryUrl,
    String foodUrl,
    String healthUrl,
    String trainingUrl) {}
