package com.patrickdd.portfolio.dto

/**
 * Combined site telemetry counters for visitors and pings.
 */
data class SiteStatsDto(
    val visitors: Int,
    val pings: Int
)
