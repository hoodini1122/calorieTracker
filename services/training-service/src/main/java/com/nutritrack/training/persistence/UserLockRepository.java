package com.nutritrack.training.persistence;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class UserLockRepository {

  private final JdbcClient jdbcClient;

  public UserLockRepository(JdbcClient jdbcClient) {
    this.jdbcClient = jdbcClient;
  }

  public void acquireUserLock(UUID userId) {
    jdbcClient
        .sql("SELECT pg_advisory_xact_lock(hashtext(:key))")
        .param("key", "training:" + userId)
        .query(Object.class)
        .optional();
  }
}
