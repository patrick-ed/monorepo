package com.patrickdd.portfolio.dto

import java.time.Instant

/**
 * Response DTO representing ping statistics for a given identifier.
 */
data class PingStatsDto(
    val identifier: String,
    val clicks: Int,
    val lastPing: Instant?
)
