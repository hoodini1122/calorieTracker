package com.nutritrack.food.service;

import com.nutritrack.food.domain.BarcodeLookupFailure;
import com.nutritrack.food.domain.BarcodeLookupFailureRepository;
import com.nutritrack.food.web.dto.BarcodeLookupFailureResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BarcodeLookupFailureService {

  public static final int DEFAULT_LIMIT = 100;
  public static final int MAX_LIMIT = 500;

  private final BarcodeLookupFailureRepository repository;

  public BarcodeLookupFailureService(BarcodeLookupFailureRepository repository) {
    this.repository = repository;
  }

  /**
   * Commits in its own transaction so the failure row persists even though the caller throws
   * {@link com.nutritrack.food.web.ProductNotFoundException} and rolls back its transaction.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public BarcodeLookupFailure recordFailure(String barcode, UUID userId) {
    BarcodeLookupFailure failure = new BarcodeLookupFailure();
    failure.setId(UUID.randomUUID());
    failure.setBarcode(barcode);
    failure.setUserId(userId);
    failure.setFailedAt(Instant.now());
    return repository.save(failure);
  }

  @Transactional(readOnly = true)
  public List<BarcodeLookupFailureResponse> listRecent(int limit) {
    int clamped = Math.max(1, Math.min(limit, MAX_LIMIT));
    return repository.findAllByOrderByFailedAtDesc(PageRequest.of(0, clamped)).stream()
        .map(
            f ->
                new BarcodeLookupFailureResponse(
                    f.getId(), f.getBarcode(), f.getUserId(), f.getFailedAt()))
        .toList();
  }
}
