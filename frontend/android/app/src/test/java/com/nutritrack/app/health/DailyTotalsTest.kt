package com.nutritrack.app.health

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class DailyTotalsTest {

    private val monday = LocalDate.of(2026, 12, 14)
    private val wednesday = LocalDate.of(2026, 12, 16)

    @Test
    fun oneEntryPerDateInTheWindow_evenWithNoBuckets() {
        val out = DailyTotals.fill(monday, wednesday, emptyMap())
        assertEquals(3, out.size)
        assertEquals(listOf(monday, monday.plusDays(1), wednesday), out.map { it.first })
        assertEquals(listOf<Double?>(null, null, null), out.map { it.second })
    }

    @Test
    fun aDayWithDataGetsItsValue_andAMissingDayStaysNull() {
        val out = DailyTotals.fill(monday, wednesday, mapOf(monday.plusDays(1) to 8000.0))
        assertEquals(listOf<Double?>(null, 8000.0, null), out.map { it.second })
    }

    @Test
    fun aBucketThatSumsToZero_isZero_notNull() {
        val out = DailyTotals.fill(monday, monday, mapOf(monday to 0.0))
        assertEquals(listOf<Double?>(0.0), out.map { it.second })
    }

    @Test
    fun aBucketWithNoMetricValue_isNull() {
        val out = DailyTotals.fill(monday, monday, mapOf(monday to null))
        assertEquals(listOf<Double?>(null), out.map { it.second })
    }
}
