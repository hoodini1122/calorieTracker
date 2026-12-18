package com.nutritrack.app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SampleDownsamplerTest {

    private fun series(n: Int): List<Int> = (0 until n).toList()

    @Test
    fun underTheCap_isUnchanged() {
        val input = series(20_000)
        assertEquals(input, SampleDownsampler.downsample(input) { it.toLong() })
    }

    @Test
    fun fiftyThousandSamples_becomeAtMostTheCap_keepingFirstAndLastReadings() {
        val input = series(50_000)

        val out = SampleDownsampler.downsample(input) { it.toLong() }

        assertTrue(out.size <= SampleDownsampler.MAX_SAMPLES_PER_ENVELOPE)
        assertEquals(input.first(), out.first())
        assertEquals(input.last(), out.last())
        // Real readings only: every kept value is one of the originals, in order.
        assertTrue(out.zipWithNext().all { (a, b) -> a < b })
    }

    @Test
    fun isDeterministic_sameInputSameOutput() {
        val input = series(50_000)
        assertEquals(SampleDownsampler.downsample(input) { it.toLong() }, SampleDownsampler.downsample(input) { it.toLong() })
    }

    @Test
    fun theStepCanNeedToGrow_andTheCapStillHolds() {
        // n = 40000: ceil(n / cap) = 2 would keep 20001 readings (the last one is off the step).
        val out = SampleDownsampler.downsample(series(40_000)) { it.toLong() }
        assertTrue(out.size <= SampleDownsampler.MAX_SAMPLES_PER_ENVELOPE)
        assertEquals(39_999, out.last())
    }

}
