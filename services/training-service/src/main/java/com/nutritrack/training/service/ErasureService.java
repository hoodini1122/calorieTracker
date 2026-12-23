package com.nutritrack.training.service;

import com.nutritrack.training.persistence.PlanRepository;
import com.nutritrack.training.persistence.SessionRepository;
import com.nutritrack.training.persistence.UserLockRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ErasureService {

  private final UserLockRepository userLockRepository;
  private final SessionRepository sessionRepository;
  private final PlanRepository planRepository;

  public ErasureService(
      UserLockRepository userLockRepository,
      SessionRepository sessionRepository,
      PlanRepository planRepository) {
    this.userLockRepository = userLockRepository;
    this.sessionRepository = sessionRepository;
    this.planRepository = planRepository;
  }

  @Transactional
  public void eraseUserData(UUID userId) {
    userLockRepository.acquireUserLock(userId);
    sessionRepository.deleteAllByUser(userId);
    planRepository.deleteAllByUser(userId);
  }
}
