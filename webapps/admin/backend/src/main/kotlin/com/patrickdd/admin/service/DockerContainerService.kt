package com.patrickdd.admin.service

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.fasterxml.jackson.annotation.JsonProperty
import com.patrickdd.admin.dto.ContainerStatusDto
import com.patrickdd.admin.dto.ContainerStatusResponseDto
import com.patrickdd.admin.dto.ContainerSummaryDto
import jakarta.annotation.PreDestroy
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.context.event.ApplicationReadyEvent
import org.springframework.context.event.EventListener
import org.springframework.core.ParameterizedTypeReference
import org.springframework.http.client.SimpleClientHttpRequestFactory
import org.springframework.stereotype.Service
import org.springframework.web.client.RestClient
import org.springframework.web.client.RestClientException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.round

/**
 * Thrown when the read-only docker-socket-proxy cannot be reached or returns an error.
 */
class DockerProxyUnavailableException(
    message: String = "Docker socket proxy unavailable",
    cause: Throwable? = null
) : RuntimeException(message, cause)

@Service
class DockerContainerService internal constructor(
    private val restClient: RestClient,
    private val clock: Clock,
    private val cacheTtl: Duration
) {

    @Autowired
    constructor(
        @Value("\${app.docker.proxy-url:http://docker-socket-proxy:2375}") proxyUrl: String
    ) : this(
        restClient = buildRestClient(proxyUrl),
        clock = Clock.systemUTC(),
        cacheTtl = DEFAULT_CACHE_TTL
    )

    private val log = LoggerFactory.getLogger(DockerContainerService::class.java)
    private val cacheLock = Any()
    private val statsExecutor: ExecutorService = Executors.newFixedThreadPool(MAX_CONCURRENT_CONTAINER_CALLS) { runnable ->
        Thread(runnable, "docker-stats-worker").apply { isDaemon = true }
    }

    @Volatile
    private var cachedEntry: CacheEntry? = null

    @EventListener(ApplicationReadyEvent::class)
    fun warmCacheOnStartup() {
        Thread({
            try {
                getContainers(forceRefresh = true)
            } catch (ex: Exception) {
                log.debug("Initial container cache warm-up skipped: {}", ex.message)
            }
        }, "docker-cache-warmup").apply { isDaemon = true }.start()
    }

    @PreDestroy
    fun shutdown() {
        statsExecutor.shutdownNow()
    }

    fun getContainers(forceRefresh: Boolean = false): ContainerStatusResponseDto {
        val now = clock.instant()
        if (!forceRefresh) {
            cachedEntry?.let { entry ->
                if (now.isBefore(entry.expiresAt)) {
                    return entry.response
                }
            }
        }

        synchronized(cacheLock) {
            val currentNow = clock.instant()
            if (!forceRefresh) {
                cachedEntry?.let { entry ->
                    if (currentNow.isBefore(entry.expiresAt)) {
                        return entry.response
                    }
                }
            }

            val fresh = fetchContainers(currentNow)
            cachedEntry = CacheEntry(fresh, currentNow.plus(cacheTtl))
            return fresh
        }
    }

    private fun fetchContainers(now: Instant): ContainerStatusResponseDto {
        val rawContainers = try {
            restClient.get()
                .uri("/containers/json?all=true")
                .retrieve()
                .body(object : ParameterizedTypeReference<List<DockerContainerListItem>>() {})
                ?: emptyList()
        } catch (ex: RestClientException) {
            log.warn("Failed to reach docker-socket-proxy: {}", ex.message)
            throw DockerProxyUnavailableException("Docker socket proxy unavailable", ex)
        }

        // Docker's /stats?stream=false samples CPU over ~1s per container; fetch concurrently so
        // total latency stays ~1-1.5s instead of N * 1.5s.
        val futures = rawContainers.map { raw ->
            CompletableFuture.supplyAsync({ buildContainerDto(raw, now) }, statsExecutor)
        }

        val dtos = futures.map { it.join() }.sortedWith(
            compareBy<ContainerStatusDto>(
                { stackSortRank(it.stack) },
                { it.stack },
                { it.name }
            )
        )

        val summary = ContainerSummaryDto(
            total = dtos.size,
            running = dtos.count { it.state == "RUNNING" },
            restarting = dtos.count { it.state == "RESTARTING" },
            exited = dtos.count { it.state == "EXITED" },
            totalCpuPercent = roundOneDecimal(dtos.sumOf { it.cpuPercent }),
            totalMemMb = dtos.sumOf { it.memMb }
        )

        return ContainerStatusResponseDto(
            fetchedAt = now,
            containers = dtos,
            summary = summary
        )
    }

    private fun buildContainerDto(raw: DockerContainerListItem, now: Instant): ContainerStatusDto {
        val fullId = raw.id
        val shortId = fullId.take(12)
        val cleanName = raw.names.firstOrNull()?.removePrefix("/")?.ifBlank { shortId } ?: shortId
        val stack = resolveStack(raw.labels, cleanName)
        val normalizedState = raw.state.uppercase()

        val inspect = fetchInspect(fullId)
        val restarts = inspect?.restartCount ?: 0
        val startedAt = parseDockerTimestamp(inspect?.state?.startedAt)
        val uptime = formatUptime(normalizedState, startedAt, raw.status, now)

        val (cpuPercent, memMb, memLimitMb) = if (normalizedState == "RUNNING" || normalizedState == "RESTARTING") {
            val stats = fetchStats(fullId)
            Triple(
                calculateCpuPercent(stats),
                calculateMemoryUsageMb(stats),
                calculateMemoryLimitMb(stats)
            )
        } else {
            Triple(0.0, 0L, 0L)
        }

        return ContainerStatusDto(
            id = shortId,
            name = cleanName,
            stack = stack,
            image = raw.image,
            state = normalizedState,
            status = raw.status,
            uptime = uptime,
            restarts = restarts,
            cpuPercent = cpuPercent,
            memMb = memMb,
            memLimitMb = memLimitMb,
            startedAt = startedAt
        )
    }

    private fun fetchInspect(containerId: String): DockerContainerInspect? {
        return try {
            restClient.get()
                .uri("/containers/{id}/json", containerId)
                .retrieve()
                .body(DockerContainerInspect::class.java)
        } catch (ex: RestClientException) {
            log.debug("Could not inspect container {}: {}", containerId.take(12), ex.message)
            null
        }
    }

    private fun fetchStats(containerId: String): DockerContainerStats? {
        return try {
            restClient.get()
                .uri("/containers/{id}/stats?stream=false", containerId)
                .retrieve()
                .body(DockerContainerStats::class.java)
        } catch (ex: RestClientException) {
            log.debug("Could not fetch stats for container {}: {}", containerId.take(12), ex.message)
            null
        }
    }

    private data class CacheEntry(
        val response: ContainerStatusResponseDto,
        val expiresAt: Instant
    )

    companion object {
        private const val MAX_CONCURRENT_CONTAINER_CALLS = 8
        private val DEFAULT_CACHE_TTL: Duration = Duration.ofSeconds(30)
        private val CONNECT_TIMEOUT: Duration = Duration.ofSeconds(3)
        private val READ_TIMEOUT: Duration = Duration.ofSeconds(5)
        private const val BYTES_PER_MIB = 1024L * 1024L
        private val PREFERRED_STACK_ORDER = listOf("portfolio", "statify", "admin", "nginx")

        internal fun buildRestClient(proxyUrl: String): RestClient {
            val requestFactory = SimpleClientHttpRequestFactory().apply {
                setConnectTimeout(CONNECT_TIMEOUT)
                setReadTimeout(READ_TIMEOUT)
            }
            return RestClient.builder()
                .baseUrl(proxyUrl.trimEnd('/'))
                .requestFactory(requestFactory)
                .build()
        }

        internal fun resolveStack(labels: Map<String, String>?, containerName: String): String {
            val composeProject = labels?.get("com.docker.compose.project")?.trim()?.lowercase()
            if (!composeProject.isNullOrBlank()) {
                return composeProject
            }
            val lower = containerName.lowercase()
            return when {
                lower == "portfolio" || lower.startsWith("portfolio-") -> "portfolio"
                lower == "statify" || lower.startsWith("statify-") -> "statify"
                lower == "admin" || lower.startsWith("admin-") || lower == "docker-socket-proxy" -> "admin"
                lower == "nginx" || lower.startsWith("nginx-") -> "nginx"
                lower.contains("-") -> lower.substringBefore("-")
                else -> "other"
            }
        }

        internal fun calculateCpuPercent(stats: DockerContainerStats?): Double {
            val cpuStats = stats?.cpuStats ?: return 0.0
            val precpuStats = stats.precpuStats ?: return 0.0
            val totalUsage = cpuStats.cpuUsage?.totalUsage ?: return 0.0
            val preTotalUsage = precpuStats.cpuUsage?.totalUsage ?: return 0.0
            val systemUsage = cpuStats.systemCpuUsage ?: return 0.0
            val preSystemUsage = precpuStats.systemCpuUsage ?: return 0.0

            val cpuDelta = totalUsage - preTotalUsage
            val systemDelta = systemUsage - preSystemUsage
            if (cpuDelta <= 0L || systemDelta <= 0L) {
                return 0.0
            }

            val onlineCpus = (cpuStats.onlineCpus
                ?: cpuStats.cpuUsage.percpuUsage?.size
                ?: 1).coerceAtLeast(1)

            val rawPercent = (cpuDelta.toDouble() / systemDelta.toDouble()) * onlineCpus * 100.0
            return roundOneDecimal(rawPercent)
        }

        internal fun calculateMemoryUsageMb(stats: DockerContainerStats?): Long {
            val memStats = stats?.memoryStats ?: return 0L
            val usage = memStats.usage ?: return 0L
            val cache = memStats.stats?.inactiveFile ?: memStats.stats?.cache ?: 0L
            val usedBytes = (usage - cache).coerceAtLeast(0L)
            return usedBytes / BYTES_PER_MIB
        }

        internal fun calculateMemoryLimitMb(stats: DockerContainerStats?): Long {
            val limit = stats?.memoryStats?.limit ?: return 0L
            return limit.coerceAtLeast(0L) / BYTES_PER_MIB
        }

        internal fun parseDockerTimestamp(raw: String?): Instant? {
            if (raw.isNullOrBlank() || raw.startsWith("0001-01-01")) {
                return null
            }
            return try {
                Instant.parse(raw)
            } catch (_: Exception) {
                null
            }
        }

        internal fun formatUptime(state: String, startedAt: Instant?, dockerStatus: String, now: Instant): String {
            if (state == "RUNNING" && startedAt != null) {
                val duration = Duration.between(startedAt, now)
                if (!duration.isNegative) {
                    val days = duration.toDays()
                    val hours = duration.toHoursPart()
                    val minutes = duration.toMinutesPart()
                    return "%dd %02dh %02dm".format(days, hours, minutes)
                }
            }
            return dockerStatus.ifBlank { "-" }
        }

        private fun stackSortRank(stack: String): Int {
            val index = PREFERRED_STACK_ORDER.indexOf(stack)
            return if (index >= 0) index else PREFERRED_STACK_ORDER.size
        }

        private fun roundOneDecimal(value: Double): Double {
            return round(value * 10.0) / 10.0
        }
    }
}

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerContainerListItem(
    @JsonProperty("Id") val id: String = "",
    @JsonProperty("Names") val names: List<String> = emptyList(),
    @JsonProperty("Image") val image: String = "",
    @JsonProperty("State") val state: String = "",
    @JsonProperty("Status") val status: String = "",
    @JsonProperty("Labels") val labels: Map<String, String>? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerContainerInspect(
    @JsonProperty("RestartCount") val restartCount: Int = 0,
    @JsonProperty("State") val state: DockerInspectState? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerInspectState(
    @JsonProperty("Status") val status: String? = null,
    @JsonProperty("StartedAt") val startedAt: String? = null,
    @JsonProperty("FinishedAt") val finishedAt: String? = null,
    @JsonProperty("ExitCode") val exitCode: Int? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerContainerStats(
    @JsonProperty("cpu_stats") val cpuStats: DockerCpuStats? = null,
    @JsonProperty("precpu_stats") val precpuStats: DockerCpuStats? = null,
    @JsonProperty("memory_stats") val memoryStats: DockerMemoryStats? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerCpuStats(
    @JsonProperty("cpu_usage") val cpuUsage: DockerCpuUsage? = null,
    @JsonProperty("system_cpu_usage") val systemCpuUsage: Long? = null,
    @JsonProperty("online_cpus") val onlineCpus: Int? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerCpuUsage(
    @JsonProperty("total_usage") val totalUsage: Long? = null,
    @JsonProperty("percpu_usage") val percpuUsage: List<Long>? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerMemoryStats(
    @JsonProperty("usage") val usage: Long? = null,
    @JsonProperty("limit") val limit: Long? = null,
    @JsonProperty("stats") val stats: DockerMemorySubStats? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class DockerMemorySubStats(
    @JsonProperty("cache") val cache: Long? = null,
    @JsonProperty("inactive_file") val inactiveFile: Long? = null
)
