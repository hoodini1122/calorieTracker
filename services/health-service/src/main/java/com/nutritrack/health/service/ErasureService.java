package com.nutritrack.health.service;

import com.nutritrack.health.persistence.HcRecordRepository;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ErasureService {

  private static final int CHUNK_SIZE = 10_000;

  private final HcRecordRepository hcRecordRepository;
  private final JdbcTemplate jdbcTemplate;

  public ErasureService(HcRecordRepository hcRecordRepository, JdbcTemplate jdbcTemplate) {
    this.hcRecordRepository = hcRecordRepository;
    this.jdbcTemplate = jdbcTemplate;
  }

  @Transactional
  public void eraseUserData(UUID userId) {
    hcRecordRepository.acquireUserLock(userId);

    int deleted;
    do {
      deleted =
          jdbcTemplate.update(
              """
              DELETE FROM hc_heart_rate_sample
              WHERE (user_id, sample_time, record_pk) IN (
                SELECT user_id, sample_time, record_pk
                FROM hc_heart_rate_sample
                WHERE user_id = ?
                LIMIT ?
              )
              """,
              userId,
              CHUNK_SIZE);
    } while (deleted == CHUNK_SIZE);

    jdbcTemplate.update(
        """
        DELETE FROM hc_sleep_stage
        WHERE record_pk IN (
          SELECT id FROM hc_record WHERE user_id = ?
        )
        """,
        userId);

    do {
      deleted =
          jdbcTemplate.update(
              """
              DELETE FROM hc_record
              WHERE id IN (
                SELECT id FROM hc_record WHERE user_id = ? LIMIT ?
              )
              """,
              userId,
              CHUNK_SIZE);
    } while (deleted == CHUNK_SIZE);

    jdbcTemplate.update("DELETE FROM health_daily_rollup WHERE user_id = ?", userId);
    jdbcTemplate.update("DELETE FROM hc_device_daily_total WHERE user_id = ?", userId);
    jdbcTemplate.update("DELETE FROM hc_sync_state WHERE user_id = ?", userId);
  }
}
