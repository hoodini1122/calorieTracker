package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SampleDownsamplerExtremaTest {

    /** 50,000 readings at 70 bpm, with a peak and a trough placed off the every-3rd-reading step. */
    private val n = 50_000
    private val peakIndex = 20_002 // 20002 % 3 == 1: not on the k = 3 boundary
    private val troughIndex = 30_001 // 30001 % 3 == 1: not on the boundary either
    private val readings: List<Long> = (0 until n).map { i ->
        when (i) {
            peakIndex -> 200L
            troughIndex -> 30L
            else -> 70L
        }
    }

    @Test
    fun peakAndTrough_offTheStep_areStillKept() {
        val out = SampleDownsampler.downsample(readings) { it }

        assertTrue(out.size <= SampleDownsampler.MAX_SAMPLES_PER_ENVELOPE)
        assertTrue("peak kept", out.contains(200L))
        assertTrue("trough kept", out.contains(30L))
        assertEquals(200L, out.maxOrNull())
        assertEquals(30L, out.minOrNull())
    }

    @Test
    fun firstAndLast_arePreserved() {
        val out = SampleDownsampler.downsample(readings) { it }
        assertEquals(readings.first(), out.first())
        assertEquals(readings.last(), out.last())
    }

    @Test
    fun keptReadings_stayInTimeOrder() {
        val indexed = readings.withIndex().toList()
        val out = SampleDownsampler.downsample(indexed) { it.value }
        val indices = out.map { it.index }
        assertEquals(indices.sorted(), indices)
        assertEquals(setOf(peakIndex, troughIndex), out.filter { it.value == 200L || it.value == 30L }.map { it.index }.toSet())
    }
}
