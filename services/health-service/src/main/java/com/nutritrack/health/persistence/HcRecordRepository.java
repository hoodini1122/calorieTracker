package com.nutritrack.health.persistence;

import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.web.SyncBatchRequest.StaleItem;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class HcRecordRepository {

  private final JdbcClient jdbcClient;
  private final JdbcTemplate jdbcTemplate;

  public HcRecordRepository(JdbcClient jdbcClient, JdbcTemplate jdbcTemplate) {
    this.jdbcClient = jdbcClient;
    this.jdbcTemplate = jdbcTemplate;
  }

  public void acquireUserLock(UUID userId) {
    long msb = userId.getMostSignificantBits();
    long lsb = userId.getLeastSignificantBits();
    int key1 = (int) (msb ^ (msb >>> 32));
    int key2 = (int) (lsb ^ (lsb >>> 32));
    jdbcTemplate.execute(
        "SELECT pg_advisory_xact_lock(?, ?)",
        (PreparedStatement ps) -> {
          ps.setInt(1, key1);
          ps.setInt(2, key2);
          ps.execute();
          return null;
        });
  }

  /**
   * The one statement that resolves resync claims. Public so the plan test can EXPLAIN the same text. The
   * join matches on the claimed id and lastModified together; the = ANY predicate on hc_record_id lets the
   * unique (user_id, hc_record_id) index serve the lookup. It does NOT filter by record type: the caller
   * (SyncService, deletion block) is the single home of the record-type guard. See that comment.
   */
  public static final String CLAIMS_SQL =
      """
      SELECT DISTINCT r.hc_record_id
      FROM hc_record r
      JOIN unnest(?::text[], ?::timestamptz[]) AS c(id, stamp)
        ON r.hc_record_id = c.id AND r.last_modified = c.stamp
      WHERE r.user_id = ?
        AND r.hc_record_id = ANY(?::text[])
      """;

  /**
   * The claimed ids whose stored row still has the lastModified the claim names. Exact match on user, type,
   * id and lastModified: a row another device has since written (a different lastModified) never matches.
   * One statement for the whole claim set, in the caller's transaction and on its connection.
   */
  public List<String> findIdsMatchingClaims(UUID userId, List<StaleItem> claims) {
    if (claims.isEmpty()) {
      return List.of();
    }
    String[] ids = claims.stream().map(StaleItem::id).toArray(String[]::new);
    Timestamp[] stamps =
        claims.stream().map(claim -> Timestamp.from(claim.lastModified())).toArray(Timestamp[]::new);
    return jdbcTemplate.execute(
        (ConnectionCallback<List<String>>)
            con -> {
              try (PreparedStatement ps = con.prepareStatement(CLAIMS_SQL)) {
                ps.setArray(1, con.createArrayOf("text", ids));
                ps.setArray(2, con.createArrayOf("timestamptz", stamps));
                ps.setObject(3, userId);
                ps.setArray(4, con.createArrayOf("text", ids));
                List<String> matched = new ArrayList<>();
                try (ResultSet rs = ps.executeQuery()) {
                  while (rs.next()) {
                    matched.add(rs.getString(1));
                  }
                }
                return matched;
              }
            });
  }

  public Map<String, ExistingRecord> findExistingByRecordIds(UUID userId, List<String> recordIds) {
    if (recordIds.isEmpty()) {
      return Map.of();
    }
    return jdbcClient
        .sql(
            """
            SELECT id, hc_record_id, record_type, start_time, end_time, start_offset_sec, local_date
            FROM hc_record
            WHERE user_id = :userId
              AND hc_record_id IN (:recordIds)
            """)
        .param("userId", userId)
        .param("recordIds", recordIds)
        .query(
            (rs, rowNum) ->
                new ExistingRecord(
                    rs.getLong("id"),
                    rs.getString("hc_record_id"),
                    HealthRecordType.valueOf(rs.getString("record_type")),
                    rs.getTimestamp("start_time").toInstant(),
                    rs.getTimestamp("end_time").toInstant(),
                    rs.getObject("start_offset_sec", Integer.class),
                    rs.getDate("local_date").toLocalDate()))
        .list()
        .stream()
        .collect(Collectors.toMap(ExistingRecord::hcRecordId, Function.identity()));
  }

  public List<UpsertOutcome> upsertBatch(
      UUID userId, List<RecordToUpsert> records, Instant receivedAt) {
    if (records.isEmpty()) {
      return List.of();
    }

    int size = records.size();
    String[] hcRecordIds = new String[size];
    String[] recordTypes = new String[size];
    Timestamp[] startTimes = new Timestamp[size];
    Timestamp[] endTimes = new Timestamp[size];
    Integer[] startOffsets = new Integer[size];
    Integer[] endOffsets = new Integer[size];
    Date[] localDates = new Date[size];
    BigDecimal[] valuesA = new BigDecimal[size];
    BigDecimal[] valuesB = new BigDecimal[size];
    Short[] subtypes = new Short[size];
    Short[] locations = new Short[size];
    String[] titles = new String[size];
    String[] dataOrigins = new String[size];
    Timestamp[] lastModifieds = new Timestamp[size];

    for (int i = 0; i < size; i++) {
      RecordToUpsert r = records.get(i);
      hcRecordIds[i] = r.hcRecordId();
      recordTypes[i] = r.recordType().name();
      startTimes[i] = Timestamp.from(r.startTime());
      endTimes[i] = Timestamp.from(r.endTime());
      startOffsets[i] = r.startOffsetSec();
      endOffsets[i] = r.endOffsetSec();
      localDates[i] = Date.valueOf(r.localDate());
      valuesA[i] = r.valueA();
      valuesB[i] = r.valueB();
      subtypes[i] = r.subtype();
      locations[i] = r.location();
      titles[i] = r.title();
      dataOrigins[i] = r.dataOrigin();
      lastModifieds[i] = Timestamp.from(r.lastModified());
    }

    String sql =
        """
        WITH incoming AS (
          SELECT * FROM unnest(
            ?::varchar[],
            ?::varchar[],
            ?::timestamptz[],
            ?::timestamptz[],
            ?::int4[],
            ?::int4[],
            ?::date[],
            ?::numeric[],
            ?::numeric[],
            ?::int2[],
            ?::int2[],
            ?::varchar[],
            ?::varchar[],
            ?::timestamptz[]
          ) AS t(
            hc_record_id,
            record_type,
            start_time,
            end_time,
            start_offset_sec,
            end_offset_sec,
            local_date,
            value_a,
            value_b,
            subtype,
            location,
            title,
            data_origin,
            last_modified
          )
        )
        INSERT INTO hc_record (
          user_id,
          hc_record_id,
          record_type,
          start_time,
          end_time,
          start_offset_sec,
          end_offset_sec,
          local_date,
          value_a,
          value_b,
          subtype,
          location,
          title,
          data_origin,
          last_modified,
          received_at
        )
        SELECT
          ?,
          t.hc_record_id,
          t.record_type,
          t.start_time,
          t.end_time,
          t.start_offset_sec,
          t.end_offset_sec,
          t.local_date,
          t.value_a,
          t.value_b,
          t.subtype,
          t.location,
          t.title,
          t.data_origin,
          t.last_modified,
          ?
        FROM incoming t
        ON CONFLICT (user_id, hc_record_id) DO UPDATE SET
          record_type = EXCLUDED.record_type,
          start_time = EXCLUDED.start_time,
          end_time = EXCLUDED.end_time,
          start_offset_sec = EXCLUDED.start_offset_sec,
          end_offset_sec = EXCLUDED.end_offset_sec,
          local_date = EXCLUDED.local_date,
          value_a = EXCLUDED.value_a,
          value_b = EXCLUDED.value_b,
          subtype = EXCLUDED.subtype,
          location = EXCLUDED.location,
          title = EXCLUDED.title,
          data_origin = EXCLUDED.data_origin,
          last_modified = EXCLUDED.last_modified,
          received_at = EXCLUDED.received_at
        WHERE hc_record.last_modified < EXCLUDED.last_modified
        RETURNING id, hc_record_id, (xmax = 0) AS inserted, local_date
        """;

    Timestamp receivedTs = Timestamp.from(receivedAt);

    return jdbcTemplate.query(
        con -> {
          PreparedStatement ps = con.prepareStatement(sql);
          ps.setArray(1, con.createArrayOf("varchar", hcRecordIds));
          ps.setArray(2, con.createArrayOf("varchar", recordTypes));
          ps.setArray(3, con.createArrayOf("timestamptz", startTimes));
          ps.setArray(4, con.createArrayOf("timestamptz", endTimes));
          ps.setArray(5, con.createArrayOf("int4", startOffsets));
          ps.setArray(6, con.createArrayOf("int4", endOffsets));
          ps.setArray(7, con.createArrayOf("date", localDates));
          ps.setArray(8, con.createArrayOf("numeric", valuesA));
          ps.setArray(9, con.createArrayOf("numeric", valuesB));
          ps.setArray(10, con.createArrayOf("int2", subtypes));
          ps.setArray(11, con.createArrayOf("int2", locations));
          ps.setArray(12, con.createArrayOf("varchar", titles));
          ps.setArray(13, con.createArrayOf("varchar", dataOrigins));
          ps.setArray(14, con.createArrayOf("timestamptz", lastModifieds));
          ps.setObject(15, userId);
          ps.setTimestamp(16, receivedTs);
          return ps;
        },
        (rs, rowNum) ->
            new UpsertOutcome(
                rs.getLong("id"),
                rs.getString("hc_record_id"),
                rs.getBoolean("inserted"),
                rs.getDate("local_date").toLocalDate()));
  }

  public int deleteSleepStages(List<Long> recordPks) {
    if (recordPks.isEmpty()) {
      return 0;
    }
    return jdbcClient
        .sql("DELETE FROM hc_sleep_stage WHERE record_pk IN (:recordPks)")
        .param("recordPks", recordPks)
        .update();
  }

  public void insertSleepStages(List<SleepStageRow> stages) {
    if (stages.isEmpty()) {
      return;
    }
    jdbcTemplate.batchUpdate(
        """
        INSERT INTO hc_sleep_stage (record_pk, start_time, end_time, stage)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (record_pk, start_time) DO UPDATE SET
          end_time = EXCLUDED.end_time,
          stage = EXCLUDED.stage
        """,
        stages,
        500,
        (ps, row) -> {
          ps.setLong(1, row.recordPk());
          ps.setTimestamp(2, Timestamp.from(row.startTime()));
          ps.setTimestamp(3, Timestamp.from(row.endTime()));
          ps.setShort(4, row.stage());
        });
  }

  public int deleteByIds(UUID userId, List<Long> recordPks) {
    if (recordPks.isEmpty()) {
      return 0;
    }
    return jdbcClient
        .sql("DELETE FROM hc_record WHERE user_id = :userId AND id IN (:recordPks)")
        .param("userId", userId)
        .param("recordPks", recordPks)
        .update();
  }

  public record ExistingRecord(
      long id,
      String hcRecordId,
      HealthRecordType recordType,
      Instant startTime,
      Instant endTime,
      Integer startOffsetSec,
      LocalDate localDate) {}

  public record RecordToUpsert(
      String hcRecordId,
      HealthRecordType recordType,
      Instant startTime,
      Instant endTime,
      Integer startOffsetSec,
      Integer endOffsetSec,
      LocalDate localDate,
      BigDecimal valueA,
      BigDecimal valueB,
      Short subtype,
      Short location,
      String title,
      String dataOrigin,
      Instant lastModified) {}

  public record UpsertOutcome(
      long id, String hcRecordId, boolean inserted, LocalDate localDate) {}

  public record SleepStageRow(long recordPk, Instant startTime, Instant endTime, short stage) {}
}
