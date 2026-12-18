package com.nutritrack.user.domain;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface AppUserRepository extends JpaRepository<AppUser, UUID> {
  Optional<AppUser> findByGoogleSub(String googleSub);

  /** The lock marker for a user, or null when the user is unlocked or does not exist. */
  @Query("select u.deletionRequestedAt from AppUser u where u.id = :id")
  Instant findDeletionRequestedAt(UUID id);
}
