package com.nutritrack.enrichment.config;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class InternalApiKeyTest {

  @Test
  void theConfiguredKeyMatchesOnlyItself() {
    assertThat(InternalApiKey.matches("s3cret-key-value", "s3cret-key-value")).isTrue();
    assertThat(InternalApiKey.matches("s3cret-key-value", "s3cret-key-valu")).isFalse();
    assertThat(InternalApiKey.matches("s3cret-key-value", "s3cret-key-value ")).isFalse();
    assertThat(InternalApiKey.matches("s3cret-key-value", "S3CRET-KEY-VALUE")).isFalse();
  }

  @Test
  void aMissingPresentedKeyNeverMatches() {
    assertThat(InternalApiKey.matches("s3cret-key-value", null)).isFalse();
    assertThat(InternalApiKey.matches("s3cret-key-value", "")).isFalse();
  }

  @Test
  void anUnsetOrBlankConfiguredKeyFailsClosedEvenForAnEmptyHeader() {
    assertThat(InternalApiKey.matches(null, null)).isFalse();
    assertThat(InternalApiKey.matches(null, "")).isFalse();
    assertThat(InternalApiKey.matches("", "")).isFalse();
    assertThat(InternalApiKey.matches("   ", "   ")).isFalse();
    assertThat(InternalApiKey.matches("", "anything")).isFalse();
  }
}
