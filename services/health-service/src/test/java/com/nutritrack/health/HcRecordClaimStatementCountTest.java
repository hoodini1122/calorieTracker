package com.nutritrack.health;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nutritrack.health.domain.HealthRecordType;
import com.nutritrack.health.persistence.HcRecordRepository;
import com.nutritrack.health.web.SyncBatchRequest.StaleItem;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * Counts the statements the claim lookup issues, at the JDBC boundary, for a claim set at the 1000-claim cap.
 * The connection and statements are mocks, so this counts what the method asks the driver to prepare and run.
 */
class HcRecordClaimStatementCountTest {

  @Test
  void aClaimSetAtTheCapIsOneStatementAndOneQuery() throws Exception {
    Connection con = mock(Connection.class);
    PreparedStatement ps = mock(PreparedStatement.class);
    ResultSet rs = mock(ResultSet.class);
    Array array = mock(Array.class);
    when(con.prepareStatement(anyString())).thenReturn(ps);
    when(con.createArrayOf(anyString(), any())).thenReturn(array);
    when(ps.executeQuery()).thenReturn(rs);
    when(rs.next()).thenReturn(false);

    JdbcTemplate template = mock(JdbcTemplate.class);
    when(template.execute(any(ConnectionCallback.class)))
        .thenAnswer(inv -> ((ConnectionCallback<?>) inv.getArgument(0)).doInConnection(con));
    HcRecordRepository repository = new HcRecordRepository(mock(JdbcClient.class), template);

    List<StaleItem> claims = new ArrayList<>();
    for (int i = 0; i < 1000; i++) {
      claims.add(new StaleItem("s-" + i, Instant.parse("2026-12-01T09:00:00Z").plusSeconds(i)));
    }
    repository.findIdsMatchingClaims(UUID.randomUUID(), HealthRecordType.STEPS, claims);

    verify(template, times(1)).execute(any(ConnectionCallback.class));
    verify(con, times(1)).prepareStatement(HcRecordRepository.CLAIMS_SQL);
    verify(ps, times(1)).executeQuery();
    verify(con, never()).prepareStatement(anyString(), any(int.class));
  }

  @Test
  void anEmptyClaimSetIssuesNoStatement() {
    JdbcTemplate template = mock(JdbcTemplate.class);
    HcRecordRepository repository = new HcRecordRepository(mock(JdbcClient.class), template);

    assertThat(repository.findIdsMatchingClaims(UUID.randomUUID(), HealthRecordType.STEPS, List.of())).isEmpty();
    verify(template, never()).execute(any(ConnectionCallback.class));
  }
}
