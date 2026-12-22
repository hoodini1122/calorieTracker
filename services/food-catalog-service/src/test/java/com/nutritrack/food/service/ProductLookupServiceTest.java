package com.nutritrack.food.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nutritrack.food.cache.ProductCache;
import com.nutritrack.food.domain.Product;
import com.nutritrack.food.domain.ProductRepository;
import com.nutritrack.food.domain.ProductSubmissionRepository;
import com.nutritrack.food.off.OffClient;
import com.nutritrack.food.web.ProductNotFoundException;
import com.nutritrack.food.web.dto.ProductResponse;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ProductLookupServiceTest {

  @Test
  void sanitizeBarcodeAcceptsDigitsAndRejectsJunk() {
    assertThat(ProductLookupService.sanitizeBarcode(" 3017620422003 ")).isEqualTo("3017620422003");
    assertThatThrownBy(() -> ProductLookupService.sanitizeBarcode("abc"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> ProductLookupService.sanitizeBarcode("123"))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void lookupByBarcodeRecordsFailureWhenAllSourcesMiss() {
    ProductRepository productRepository = mock(ProductRepository.class);
    ProductSubmissionRepository submissionRepository = mock(ProductSubmissionRepository.class);
    ProductCache productCache = mock(ProductCache.class);
    OffClient offClient = mock(OffClient.class);
    ProductMapper productMapper = mock(ProductMapper.class);
    OffProductUpsertService upsertService = mock(OffProductUpsertService.class);
    ProductEnrichmentService enrichmentService = mock(ProductEnrichmentService.class);
    NevoEnrichmentService nevoEnrichmentService = mock(NevoEnrichmentService.class);
    BarcodeLookupFailureService failureService = mock(BarcodeLookupFailureService.class);

    ProductLookupService service =
        new ProductLookupService(
            productRepository,
            submissionRepository,
            productCache,
            offClient,
            productMapper,
            upsertService,
            enrichmentService,
            nevoEnrichmentService,
            failureService);

    UUID caller = UUID.randomUUID();
    String barcode = "0000000000000";
    when(productCache.getByBarcode(barcode)).thenReturn(Optional.empty());
    when(productRepository.findByBarcode(barcode)).thenReturn(Optional.empty());
    when(submissionRepository.findFirstByBarcodeAndSubmitterUserIdAndStatusIn(
            org.mockito.ArgumentMatchers.eq(barcode),
            org.mockito.ArgumentMatchers.eq(caller),
            org.mockito.ArgumentMatchers.anyList()))
        .thenReturn(Optional.empty());
    when(offClient.fetchByBarcode(barcode)).thenReturn(Optional.empty());

    assertThatThrownBy(() -> service.lookupByBarcode(barcode, caller))
        .isInstanceOf(ProductNotFoundException.class);

    verify(failureService).recordFailure(barcode, caller);
  }

  @Test
  void lookupByBarcodeDoesNotRecordFailureWhenFoundInDb() {
    ProductRepository productRepository = mock(ProductRepository.class);
    ProductSubmissionRepository submissionRepository = mock(ProductSubmissionRepository.class);
    ProductCache productCache = mock(ProductCache.class);
    OffClient offClient = mock(OffClient.class);
    ProductMapper productMapper = mock(ProductMapper.class);
    OffProductUpsertService upsertService = mock(OffProductUpsertService.class);
    ProductEnrichmentService enrichmentService = mock(ProductEnrichmentService.class);
    NevoEnrichmentService nevoEnrichmentService = mock(NevoEnrichmentService.class);
    BarcodeLookupFailureService failureService = mock(BarcodeLookupFailureService.class);

    ProductLookupService service =
        new ProductLookupService(
            productRepository,
            submissionRepository,
            productCache,
            offClient,
            productMapper,
            upsertService,
            enrichmentService,
            nevoEnrichmentService,
            failureService);

    String barcode = "3017620422003";
    Product product = new Product();
    product.setBarcode(barcode);
    ProductResponse response =
        new ProductResponse(
            UUID.randomUUID(),
            null,
            barcode,
            "OFF",
            "Nutella",
            "Ferrero",
            null,
            null,
            null,
            null,
            null,
            null,
            List.of(),
            null,
            null,
            null,
            List.of());

    when(productCache.getByBarcode(barcode)).thenReturn(Optional.empty());
    when(productRepository.findByBarcode(barcode)).thenReturn(Optional.of(product));
    when(enrichmentService.enrichIfSparse(product)).thenReturn(product);
    when(nevoEnrichmentService.enrichMissingMicros(product)).thenReturn(product);
    when(productMapper.toResponse(product)).thenReturn(response);

    assertThat(service.lookupByBarcode(barcode, UUID.randomUUID())).isEqualTo(response);
    verify(failureService, never()).recordFailure(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.any());
  }
}
