package com.nutritrack.user;

import java.io.IOException;
import java.io.UncheckedIOException;

/** One set of downstream stubs for the whole test JVM. Each stub is reset by the test that uses it. */
final class Downstreams {

  static final DownstreamStub AUTH;
  static final DownstreamStub DIARY;
  static final DownstreamStub FOOD;
  static final DownstreamStub HEALTH;
  static final DownstreamStub TRAINING;

  static {
    try {
      AUTH = new DownstreamStub();
      DIARY = new DownstreamStub();
      FOOD = new DownstreamStub();
      HEALTH = new DownstreamStub();
      TRAINING = new DownstreamStub();
    } catch (IOException ex) {
      throw new UncheckedIOException(ex);
    }
  }

  private Downstreams() {}

  static void resetAll() {
    AUTH.reset();
    DIARY.reset();
    FOOD.reset();
    HEALTH.reset();
    TRAINING.reset();
  }
}
