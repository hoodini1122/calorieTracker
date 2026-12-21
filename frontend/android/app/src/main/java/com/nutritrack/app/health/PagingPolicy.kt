package com.nutritrack.app.health

/**
 * Hard upper bounds on what one bridge call returns. One call reads exactly one Health Connect page,
 * so a call can never return an unbounded payload.
 *
 * Heart rate pages are smaller: each record carries a sample series, so 100 records keeps one page
 * near the plan's 20000-sample batch cap for typical one-minute records. The plugin does not split
 * a page further; a single record with more samples than the cap is M5's batch splitting problem.
 */
object PagingPolicy {
    const val MAX_PAGE_RECORDS = 1000
    private const val HEART_RATE_PAGE_RECORDS = 100

    fun pageSizeFor(type: HcType): Int = when (type) {
        HcType.HEART_RATE -> HEART_RATE_PAGE_RECORDS
        else -> MAX_PAGE_RECORDS
    }
}
