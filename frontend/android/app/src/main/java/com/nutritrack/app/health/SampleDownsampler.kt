package com.nutritrack.app.health

/**
 * Keeps one heart-rate envelope under the per-request sample cap (plan §4.3: samples <= 20000 per
 * request). Only real readings are kept, never averages.
 *
 * Kept, in time order: every k-th reading, the first and the last reading, and the global minimum and
 * maximum readings. The extrema matter because daily resting heart rate and min/max aggregates depend
 * on them; decimation alone can drop them. Ties keep the first occurrence.
 *
 * Deterministic: the same input always gives the same output, so a re-read of the same record yields
 * the same envelope and the server's replace-per-envelope stays idempotent.
 *
 * Step k starts at ceil(n / cap) and grows until the kept count, extrema included, fits the cap.
 */
object SampleDownsampler {
    const val MAX_SAMPLES_PER_ENVELOPE = 20_000

    fun <T> downsample(
        items: List<T>,
        cap: Int = MAX_SAMPLES_PER_ENVELOPE,
        bpmOf: (T) -> Long,
    ): List<T> {
        val n = items.size
        if (n <= cap) return items
        val minIndex = items.indices.minBy { bpmOf(items[it]) }
        val maxIndex = items.indices.maxBy { bpmOf(items[it]) }
        var k = (n + cap - 1) / cap
        while (keptCount(n, k, minIndex, maxIndex) > cap) k++
        val keep = BooleanArray(n)
        for (i in 0 until n) if (i % k == 0) keep[i] = true
        keep[n - 1] = true
        keep[minIndex] = true
        keep[maxIndex] = true
        val kept = ArrayList<T>(keptCount(n, k, minIndex, maxIndex))
        for (i in 0 until n) if (keep[i]) kept.add(items[i])
        return kept
    }

    /** Readings kept at step k: multiples of k, the last reading, and the two extrema (deduplicated). */
    private fun keptCount(n: Int, k: Int, minIndex: Int, maxIndex: Int): Int {
        val keep = HashSet<Int>()
        var i = 0
        while (i < n) {
            keep.add(i)
            i += k
        }
        keep.add(n - 1)
        keep.add(minIndex)
        keep.add(maxIndex)
        return keep.size
    }
}
