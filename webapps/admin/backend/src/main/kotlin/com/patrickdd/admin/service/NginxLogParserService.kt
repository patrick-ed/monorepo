package com.patrickdd.admin.service

import com.fasterxml.jackson.databind.ObjectMapper
import com.patrickdd.admin.dto.HostTrafficDto
import com.patrickdd.admin.dto.NginxErrorLogEntryDto
import com.patrickdd.admin.dto.TrafficWindowStatsDto
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import java.io.RandomAccessFile
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.OffsetDateTime
import kotlin.math.roundToLong

data class NginxLogSummary(
    val logVolumeAvailable: Boolean,
    val logSourcePath: String,
    val trafficByHost: List<HostTrafficDto>,
    val recentErrors: List<NginxErrorLogEntryDto>
)

@Service
class NginxLogParserService(
    private val logFilePath: String,
    private val objectMapper: ObjectMapper,
    private val clock: Clock = Clock.systemUTC(),
    private val maxTailBytes: Long = DEFAULT_MAX_TAIL_BYTES,
    private val maxRecentErrors: Int = DEFAULT_MAX_RECENT_ERRORS
) {

    @Autowired
    constructor(
        @Value("\${app.monitoring.nginx-access-log-path:/var/log/nginx/admin-access.log}")
        logFilePath: String,
        objectMapper: ObjectMapper
    ) : this(
        logFilePath = logFilePath,
        objectMapper = objectMapper,
        clock = Clock.systemUTC(),
        maxTailBytes = DEFAULT_MAX_TAIL_BYTES,
        maxRecentErrors = DEFAULT_MAX_RECENT_ERRORS
    )

    companion object {
        const val DEFAULT_MAX_TAIL_BYTES: Long = 2L * 1024L * 1024L // 2 MB bounded tail read
        const val DEFAULT_MAX_RECENT_ERRORS: Int = 50
        private val WINDOW_15M: Duration = Duration.ofMinutes(15)
        private val WINDOW_1H: Duration = Duration.ofHours(1)
    }

    private class MutableWindowCounter {
        var total: Long = 0
        var status2xx: Long = 0
        var status4xx: Long = 0
        var status5xx: Long = 0

        fun record(status: Int) {
            total++
            when (status) {
                in 200..299 -> status2xx++
                in 400..499 -> status4xx++
                in 500..599 -> status5xx++
            }
        }

        fun toDto(): TrafficWindowStatsDto = TrafficWindowStatsDto(
            total = total,
            status2xx = status2xx,
            status4xx = status4xx,
            status5xx = status5xx
        )
    }

    fun parseLogs(): NginxLogSummary {
        val path = Path.of(logFilePath)
        if (!Files.exists(path) || !Files.isRegularFile(path) || !Files.isReadable(path)) {
            return NginxLogSummary(
                logVolumeAvailable = false,
                logSourcePath = logFilePath,
                trafficByHost = emptyList(),
                recentErrors = emptyList()
            )
        }

        val lines = try {
            readBoundedTailLines(path)
        } catch (_: Exception) {
            return NginxLogSummary(
                logVolumeAvailable = false,
                logSourcePath = logFilePath,
                trafficByHost = emptyList(),
                recentErrors = emptyList()
            )
        }

        val now = Instant.now(clock)
        val cutoff15m = now.minus(WINDOW_15M)
        val cutoff1h = now.minus(WINDOW_1H)

        val counters15m = mutableMapOf<String, MutableWindowCounter>()
        val counters1h = mutableMapOf<String, MutableWindowCounter>()
        val errors = mutableListOf<NginxErrorLogEntryDto>()

        for (rawLine in lines) {
            val line = rawLine.trim()
            if (line.isEmpty() || !line.startsWith("{")) {
                continue
            }

            val node = try {
                objectMapper.readTree(line)
            } catch (_: Exception) {
                continue
            }

            if (!node.isObject) {
                continue
            }

            val timeText = node.path("time").asText("").trim()
            val rawHost = node.path("host").asText("").trim()
            val statusNode = node.path("status")
            if (timeText.isEmpty() || rawHost.isEmpty() || !statusNode.isInt) {
                continue
            }

            val timestamp = parseTimestamp(timeText) ?: continue
            if (timestamp.isBefore(cutoff1h)) {
                continue
            }

            val host = normalizeHost(rawHost)
            val status = statusNode.asInt()

            counters1h.computeIfAbsent(host) { MutableWindowCounter() }.record(status)
            if (!timestamp.isBefore(cutoff15m)) {
                counters15m.computeIfAbsent(host) { MutableWindowCounter() }.record(status)
            }

            if (status >= 400) {
                val method = node.path("method").asText("GET").ifBlank { "GET" }
                val uri = node.path("uri").asText("/").ifBlank { "/" }
                val upstream = node.path("upstream").asText("-").ifBlank { "-" }
                val requestTimeSec = node.path("request_time").asDouble(0.0)
                val requestTimeMs = (requestTimeSec * 1000.0).roundToLong().coerceAtLeast(0L)

                errors.add(
                    NginxErrorLogEntryDto(
                        timestamp = timestamp,
                        status = status,
                        host = host,
                        method = method,
                        path = uri,
                        upstream = upstream,
                        requestTimeMs = requestTimeMs
                    )
                )
            }
        }

        val allHosts = (counters1h.keys + counters15m.keys).sorted()
        val trafficByHost = allHosts.map { host ->
            HostTrafficDto(
                host = host,
                window15m = counters15m[host]?.toDto() ?: TrafficWindowStatsDto(0, 0, 0, 0),
                window1h = counters1h[host]?.toDto() ?: TrafficWindowStatsDto(0, 0, 0, 0)
            )
        }

        val recentErrors = errors
            .sortedByDescending { it.timestamp }
            .take(maxRecentErrors)

        return NginxLogSummary(
            logVolumeAvailable = true,
            logSourcePath = logFilePath,
            trafficByHost = trafficByHost,
            recentErrors = recentErrors
        )
    }

    private fun readBoundedTailLines(path: Path): List<String> {
        RandomAccessFile(path.toFile(), "r").use { raf ->
            val fileLength = raf.length()
            if (fileLength == 0L) {
                return emptyList()
            }

            val startOffset = (fileLength - maxTailBytes).coerceAtLeast(0L)
            val bytesToRead = (fileLength - startOffset).toInt()
            val buffer = ByteArray(bytesToRead)

            raf.seek(startOffset)
            raf.readFully(buffer)

            val content = String(buffer, StandardCharsets.UTF_8)
            val effectiveContent = if (startOffset > 0L) {
                val firstNewline = content.indexOf('\n')
                if (firstNewline >= 0) content.substring(firstNewline + 1) else ""
            } else {
                content
            }

            return effectiveContent.lineSequence().toList()
        }
    }

    private fun parseTimestamp(raw: String): Instant? {
        return try {
            OffsetDateTime.parse(raw).toInstant()
        } catch (_: Exception) {
            try {
                Instant.parse(raw)
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun normalizeHost(rawHost: String): String {
        val lower = rawHost.lowercase()
        val colonIdx = lower.indexOf(':')
        return if (colonIdx > 0) lower.substring(0, colonIdx) else lower
    }
}
