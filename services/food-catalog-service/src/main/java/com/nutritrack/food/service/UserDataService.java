package com.nutritrack.food.service;

import com.nutritrack.food.domain.ProductSubmissionRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Account deletion for the food catalogue. The user's submissions are deleted. Published products stay: they are
 * shared catalogue data and carry no user column. Where the user was the reviewer of someone else's submission,
 * the reviewer link is cleared. Idempotent.
 */
@Service
public class UserDataService {

  private final ProductSubmissionRepository submissions;

  public UserDataService(ProductSubmissionRepository submissions) {
    this.submissions = submissions;
  }

  @Transactional
  public void deleteAllForUser(UUID userId) {
    submissions.clearReviewer(userId);
    submissions.deleteBySubmitterUserId(userId);
  }
}
