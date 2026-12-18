package com.nutritrack.app.health

/**
 * Keeps one heart-rate envelope under the per-request sample cap (plan §4.3: samples <= 20000 per
 * request). Real readings only, never averages: min, max and resting heart rate depend on them.
 *
 * Deterministic: the same input always gives the same output, so a re-read of the same record yields
 * the same envelope and the server's replace-per-envelope stays idempotent. The first and last
 * readings are always kept.
 *
 * Step k = ceil(n / cap). If the kept count would still exceed the cap (it can, by one, when the last
 * reading is not on the step), k grows until it fits.
 */
object SampleDownsampler {
    const val MAX_SAMPLES_PER_ENVELOPE = 20_000

    fun <T> downsample(items: List<T>, cap: Int = MAX_SAMPLES_PER_ENVELOPE): List<T> {
        val n = items.size
        if (n <= cap) return items
        var k = (n + cap - 1) / cap
        while (keptCount(n, k) > cap) k++
        val kept = ArrayList<T>(keptCount(n, k))
        for (i in 0 until n) {
            if (i % k == 0 || i == n - 1) kept.add(items[i])
        }
        return kept
    }

    /** Number of readings kept for n readings at step k: multiples of k, plus the last reading. */
    private fun keptCount(n: Int, k: Int): Int {
        val multiples = (n - 1) / k + 1
        val lastIsMultiple = (n - 1) % k == 0
        return if (lastIsMultiple) multiples else multiples + 1
    }
}
