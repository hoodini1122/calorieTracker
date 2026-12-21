package com.nutritrack.app.health

import java.time.LocalDate

/**
 * One entry per date in the inclusive window [from, to]. A date with no aggregate bucket, or a bucket
 * with no value for the metric, gets null: "no data", not zero. A bucket that sums to zero gives 0.
 * Pure, so the rule is tested on the JVM.
 */
object DailyTotals {
    fun fill(from: LocalDate, to: LocalDate, valuesByDate: Map<LocalDate, Double?>): List<Pair<LocalDate, Double?>> {
        val out = ArrayList<Pair<LocalDate, Double?>>()
        var d = from
        while (!d.isAfter(to)) {
            out.add(d to valuesByDate[d])
            d = d.plusDays(1)
        }
        return out
    }
}
