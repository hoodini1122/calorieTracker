package com.nutritrack.user;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * A counting stand-in for one downstream service. It records every call and the key header it received, answers
 * with a configurable status, and can hold a request open on a latch so a test controls interleaving.
 */
final class DownstreamStub implements AutoCloseable {

  private final HttpServer server;
  final AtomicInteger hits = new AtomicInteger();
  final List<String> keys = Collections.synchronizedList(new ArrayList<>());
  final List<String> methods = Collections.synchronizedList(new ArrayList<>());
  final List<String> paths = Collections.synchronizedList(new ArrayList<>());
  volatile int status = 204;
  volatile CountDownLatch arrived;
  volatile CountDownLatch release;

  DownstreamStub() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", this::handle);
    server.start();
  }

  private void handle(HttpExchange exchange) throws IOException {
    hits.incrementAndGet();
    methods.add(exchange.getRequestMethod());
    paths.add(exchange.getRequestURI().getRawPath());
    List<String> values = exchange.getRequestHeaders().get("X-Internal-Api-Key");
    keys.add(values == null ? null : values.get(0));
    CountDownLatch gateArrived = arrived;
    CountDownLatch gateRelease = release;
    if (gateArrived != null) {
      gateArrived.countDown();
    }
    if (gateRelease != null) {
      try {
        gateRelease.await(15, TimeUnit.SECONDS);
      } catch (InterruptedException ex) {
        Thread.currentThread().interrupt();
      }
    }
    exchange.sendResponseHeaders(status, -1);
    exchange.close();
  }

  String url() {
    return "http://127.0.0.1:" + server.getAddress().getPort();
  }

  void reset() {
    hits.set(0);
    keys.clear();
    methods.clear();
    paths.clear();
    status = 204;
    arrived = null;
    release = null;
  }

  @Override
  public void close() {
    server.stop(0);
  }
}
