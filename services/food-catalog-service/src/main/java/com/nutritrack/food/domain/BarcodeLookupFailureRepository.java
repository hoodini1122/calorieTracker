package com.nutritrack.food.domain;

import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BarcodeLookupFailureRepository extends JpaRepository<BarcodeLookupFailure, UUID> {

  List<BarcodeLookupFailure> findAllByOrderByFailedAtDesc(Pageable pageable);
}
