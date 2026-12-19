package com.patrickdd.admin.dto

import java.time.Instant

/**
 * Read-only status and resource usage snapshot for a single Docker container.
 */
data class ContainerStatusDto(
    val id: String,
    val name: String,
    val stack: String,
    val image: String,
    val state: String,
    val status: String,
    val uptime: String,
    val restarts: Int,
    val cpuPercent: Double,
    val memMb: Long,
    val memLimitMb: Long,
    val startedAt: Instant? = null
)

/**
 * Aggregate counters across all reported containers.
 */
data class ContainerSummaryDto(
    val total: Int,
    val running: Int,
    val restarting: Int,
    val exited: Int,
    val totalCpuPercent: Double,
    val totalMemMb: Long
)

/**
 * Response payload for GET /api/v1/containers.
 */
data class ContainerStatusResponseDto(
    val fetchedAt: Instant,
    val containers: List<ContainerStatusDto>,
    val summary: ContainerSummaryDto
)
