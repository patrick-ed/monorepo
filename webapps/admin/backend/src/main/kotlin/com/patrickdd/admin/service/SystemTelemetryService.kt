package com.patrickdd.admin.service

import com.patrickdd.admin.dto.DiskTelemetryDto
import com.patrickdd.admin.dto.LoadAverageDto
import com.patrickdd.admin.dto.MemoryTelemetryDto
import com.patrickdd.admin.dto.SystemTelemetryDto
import com.patrickdd.admin.utils.TimeUtils
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import java.io.File
import java.net.InetAddress
import java.nio.file.Files
import java.nio.file.Path
import java.time.Instant
import kotlin.math.roundToLong
import kotlin.time.Duration.Companion.seconds

@Service
class SystemTelemetryService(
    @Value("\${app.telemetry.thermal-path:/host/sys/class/thermal/thermal_zone0/temp}")
    private val thermalPath: String = "/host/sys/class/thermal/thermal_zone0/temp",

    @Value("\${app.telemetry.thermal-fallback-path:/sys/class/thermal/thermal_zone0/temp}")
    private val thermalFallbackPath: String = "/sys/class/thermal/thermal_zone0/temp",

    @Value("\${app.telemetry.loadavg-path:/host/proc/loadavg}")
    private val loadavgPath: String = "/host/proc/loadavg",

    @Value("\${app.telemetry.loadavg-fallback-path:/proc/loadavg}")
    private val loadavgFallbackPath: String = "/proc/loadavg",

    @Value("\${app.telemetry.meminfo-path:/host/proc/meminfo}")
    private val meminfoPath: String = "/host/proc/meminfo",

    @Value("\${app.telemetry.meminfo-fallback-path:/proc/meminfo}")
    private val meminfoFallbackPath: String = "/proc/meminfo",

    @Value("\${app.telemetry.uptime-path:/host/proc/uptime}")
    private val uptimePath: String = "/host/proc/uptime",

    @Value("\${app.telemetry.uptime-fallback-path:/proc/uptime}")
    private val uptimeFallbackPath: String = "/proc/uptime",

    @Value("\${app.telemetry.disk-path:/}")
    private val diskPath: String = "/"
) {
    private val logger = LoggerFactory.getLogger(SystemTelemetryService::class.java)

    fun collectTelemetry(): SystemTelemetryDto {
        val uptimeSeconds = readUptimeSeconds()
        val uptimeFormatted = uptimeSeconds?.let { TimeUtils.formatDuration(it.seconds) }

        return SystemTelemetryDto(
            collectedAt = Instant.now(),
            hostname = resolveHostname(),
            kernelVersion = resolveKernelVersion(),
            cpuCores = Runtime.getRuntime().availableProcessors(),
            cpuTempCelsius = readCpuTemperatureCelsius(),
            loadAverage = readLoadAverage(),
            memory = readMemoryTelemetry(),
            disk = readDiskTelemetry(),
            uptimeSeconds = uptimeSeconds,
            uptimeFormatted = uptimeFormatted
        )
    }

    internal fun readCpuTemperatureCelsius(): Double? {
        val content = readFirstReadable(thermalPath, thermalFallbackPath) ?: return null
        return runCatching {
            val rawMilliDegrees = content.trim().toDouble()
            require(rawMilliDegrees.isFinite()) { "Non-finite temperature value" }
            roundOneDecimal(rawMilliDegrees / 1000.0)
        }.onFailure {
            logger.warn("Failed to parse CPU temperature from '{}'", content.trim(), it)
        }.getOrNull()
    }

    internal fun readLoadAverage(): LoadAverageDto? {
        val content = readFirstReadable(loadavgPath, loadavgFallbackPath) ?: return null
        return runCatching {
            val parts = content.trim().split(Regex("\\s+"))
            if (parts.size < 3) {
                throw IllegalArgumentException("Expected at least 3 load average fields")
            }
            val one = parts[0].toDouble()
            val five = parts[1].toDouble()
            val fifteen = parts[2].toDouble()
            require(one.isFinite() && five.isFinite() && fifteen.isFinite()) { "Non-finite load average" }
            LoadAverageDto(
                oneMinute = roundTwoDecimals(one),
                fiveMinutes = roundTwoDecimals(five),
                fifteenMinutes = roundTwoDecimals(fifteen)
            )
        }.onFailure {
            logger.warn("Failed to parse loadavg from '{}'", content.trim(), it)
        }.getOrNull()
    }

    internal fun readMemoryTelemetry(): MemoryTelemetryDto? {
        val content = readFirstReadable(meminfoPath, meminfoFallbackPath) ?: return null
        return runCatching {
            val valuesKb = mutableMapOf<String, Long>()
            content.lineSequence().forEach { line ->
                val colonIdx = line.indexOf(':')
                if (colonIdx > 0) {
                    val key = line.substring(0, colonIdx).trim()
                    val valueToken = line.substring(colonIdx + 1).trim().split(Regex("\\s+")).firstOrNull()
                    val parsed = valueToken?.toLongOrNull()
                    if (parsed != null) {
                        valuesKb[key] = parsed
                    }
                }
            }

            val totalKb = valuesKb["MemTotal"]
                ?: throw IllegalArgumentException("MemTotal missing from meminfo")
            val availableKb = valuesKb["MemAvailable"]
                ?: ((valuesKb["MemFree"] ?: 0L) + (valuesKb["Buffers"] ?: 0L) + (valuesKb["Cached"] ?: 0L))
            val swapTotalKb = valuesKb["SwapTotal"] ?: 0L
            val swapFreeKb = valuesKb["SwapFree"] ?: 0L

            val totalBytes = totalKb * 1024L
            val availableBytes = availableKb.coerceAtMost(totalKb) * 1024L
            val usedBytes = (totalBytes - availableBytes).coerceAtLeast(0L)
            val usedPercent = calculatePercent(usedBytes, totalBytes)

            val swapTotalBytes = swapTotalKb * 1024L
            val swapFreeBytes = swapFreeKb.coerceAtMost(swapTotalKb) * 1024L
            val swapUsedBytes = (swapTotalBytes - swapFreeBytes).coerceAtLeast(0L)
            val swapUsedPercent = calculatePercent(swapUsedBytes, swapTotalBytes)

            MemoryTelemetryDto(
                totalBytes = totalBytes,
                availableBytes = availableBytes,
                usedBytes = usedBytes,
                usedPercent = usedPercent,
                swapTotalBytes = swapTotalBytes,
                swapFreeBytes = swapFreeBytes,
                swapUsedBytes = swapUsedBytes,
                swapUsedPercent = swapUsedPercent
            )
        }.onFailure {
            logger.warn("Failed to parse meminfo", it)
        }.getOrNull()
    }

    internal fun readUptimeSeconds(): Long? {
        val content = readFirstReadable(uptimePath, uptimeFallbackPath) ?: return null
        return runCatching {
            val firstToken = content.trim().split(Regex("\\s+")).firstOrNull()
                ?: throw IllegalArgumentException("Empty uptime file")
            val secondsDouble = firstToken.toDouble()
            require(secondsDouble.isFinite()) { "Non-finite uptime value" }
            secondsDouble.toLong().coerceAtLeast(0L)
        }.onFailure {
            logger.warn("Failed to parse uptime from '{}'", content.trim(), it)
        }.getOrNull()
    }

    internal fun readDiskTelemetry(): DiskTelemetryDto? {
        return runCatching {
            val target = File(diskPath)
            if (!target.exists()) {
                return null
            }
            val totalBytes = target.totalSpace
            if (totalBytes <= 0L) {
                return null
            }
            val freeBytes = target.usableSpace.coerceAtMost(totalBytes)
            val usedBytes = (totalBytes - freeBytes).coerceAtLeast(0L)
            DiskTelemetryDto(
                path = diskPath,
                totalBytes = totalBytes,
                freeBytes = freeBytes,
                usedBytes = usedBytes,
                usedPercent = calculatePercent(usedBytes, totalBytes)
            )
        }.onFailure {
            logger.warn("Failed to read disk telemetry for path '{}'", diskPath, it)
        }.getOrNull()
    }

    private fun readFirstReadable(primary: String, fallback: String): String? {
        for (candidate in listOf(primary, fallback)) {
            if (candidate.isBlank()) continue
            val path = Path.of(candidate)
            if (Files.isRegularFile(path) && Files.isReadable(path)) {
                val readResult = runCatching { Files.readString(path) }
                if (readResult.isSuccess) {
                    return readResult.getOrNull()
                }
                logger.debug("Could not read telemetry file '{}'", candidate, readResult.exceptionOrNull())
            }
        }
        return null
    }

    private fun resolveHostname(): String {
        return runCatching { InetAddress.getLocalHost().hostName }
            .getOrDefault("unknown")
            .ifBlank { "unknown" }
    }

    private fun resolveKernelVersion(): String {
        val osName = System.getProperty("os.name", "Linux").trim()
        val osVersion = System.getProperty("os.version", "").trim().substringBefore("-")
        return if (osVersion.isNotEmpty()) "$osName $osVersion" else osName
    }

    private fun calculatePercent(used: Long, total: Long): Double {
        if (total <= 0L) return 0.0
        return roundOneDecimal((used.toDouble() / total.toDouble()) * 100.0)
    }

    private fun roundOneDecimal(value: Double): Double = (value * 10.0).roundToLong() / 10.0

    private fun roundTwoDecimals(value: Double): Double = (value * 100.0).roundToLong() / 100.0
}
