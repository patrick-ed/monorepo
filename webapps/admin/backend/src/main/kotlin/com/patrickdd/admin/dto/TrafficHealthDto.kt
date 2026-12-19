package com.patrickdd.admin.dto

import java.time.Instant

data class TrafficHealthDto(
    val timestamp: Instant,
    val logVolumeAvailable: Boolean,
    val logSourcePath: String,
    val services: List<ServiceHealthDto>,
    val trafficByHost: List<HostTrafficDto>,
    val recentErrors: List<NginxErrorLogEntryDto>
)

data class ServiceHealthDto(
    val host: String,
    val upstream: String,
    val probeUrl: String,
    val status: String,
    val httpStatus: Int?,
    val latencyMs: Long,
    val error: String? = null
)

data class HostTrafficDto(
    val host: String,
    val window15m: TrafficWindowStatsDto,
    val window1h: TrafficWindowStatsDto
)

data class TrafficWindowStatsDto(
    val total: Long,
    val status2xx: Long,
    val status4xx: Long,
    val status5xx: Long
)

data class NginxErrorLogEntryDto(
    val timestamp: Instant,
    val status: Int,
    val host: String,
    val method: String,
    val path: String,
    val upstream: String,
    val requestTimeMs: Long
)
