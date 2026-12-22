package com.nutritrack.food.web.dto;

import java.time.Instant;
import java.util.UUID;

public record BarcodeLookupFailureResponse(
    UUID id, String barcode, UUID userId, Instant failedAt) {}
