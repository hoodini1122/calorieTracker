package com.nutritrack.user.domain;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface AccountDeletionRepository extends JpaRepository<AccountDeletion, UUID> {

  @Query(
      "select j from AccountDeletion j where j.completedAt is null and j.nextAttemptAt <= :now"
          + " order by j.nextAttemptAt")
  List<AccountDeletion> findDue(Instant now);

  @Query("select j from AccountDeletion j where j.completedAt is null")
  List<AccountDeletion> findPending();
}
