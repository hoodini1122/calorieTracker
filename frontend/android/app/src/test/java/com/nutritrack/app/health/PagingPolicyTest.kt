package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PagingPolicyTest {

    @Test
    fun heartRate_pagesAreBoundedToOneHundredRecords() {
        assertEquals(100, PagingPolicy.pageSizeFor(HcType.HEART_RATE))
        assertTrue(PagingPolicy.pageSizeFor(HcType.HEART_RATE) <= PagingPolicy.MAX_PAGE_RECORDS)
    }

    @Test
    fun everyType_isWithinTheHardPageBound() {
        HcType.entries.forEach { type ->
            val size = PagingPolicy.pageSizeFor(type)
            assertTrue("$type page size $size", size in 1..PagingPolicy.MAX_PAGE_RECORDS)
        }
    }

    @Test
    fun hardBound_isTheHealthConnectDefaultPage() {
        assertEquals(1000, PagingPolicy.MAX_PAGE_RECORDS)
    }
}
