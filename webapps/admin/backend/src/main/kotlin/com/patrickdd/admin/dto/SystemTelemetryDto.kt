package com.patrickdd.admin.dto

import java.time.Instant

/**
 * Snapshot of read-only host telemetry collected from the Raspberry Pi / Linux host.
 */
data class SystemTelemetryDto(
    val collectedAt: Instant,
    val hostname: String,
    val kernelVersion: String,
    val cpuCores: Int,
    val cpuTempCelsius: Double?,
    val loadAverage: LoadAverageDto?,
    val memory: MemoryTelemetryDto?,
    val disk: DiskTelemetryDto?,
    val uptimeSeconds: Long?,
    val uptimeFormatted: String?
)

data class LoadAverageDto(
    val oneMinute: Double,
    val fiveMinutes: Double,
    val fifteenMinutes: Double
)

data class MemoryTelemetryDto(
    val totalBytes: Long,
    val availableBytes: Long,
    val usedBytes: Long,
    val usedPercent: Double,
    val swapTotalBytes: Long,
    val swapFreeBytes: Long,
    val swapUsedBytes: Long,
    val swapUsedPercent: Double
)

data class DiskTelemetryDto(
    val path: String,
    val totalBytes: Long,
    val freeBytes: Long,
    val usedBytes: Long,
    val usedPercent: Double
)
