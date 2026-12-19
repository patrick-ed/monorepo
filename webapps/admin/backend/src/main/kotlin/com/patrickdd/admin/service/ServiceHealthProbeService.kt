package com.patrickdd.admin.service

import com.patrickdd.admin.dto.ServiceHealthDto
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.stereotype.Service
import java.net.ConnectException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.HttpTimeoutException
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

data class ServiceProbeTarget(
    val host: String,
    val upstream: String,
    val probeUrl: String
)

@Service
class ServiceHealthProbeService(
    private val httpClient: HttpClient,
    private val targets: List<ServiceProbeTarget>,
    private val timeout: Duration = DEFAULT_TIMEOUT
) {

    @Autowired
    constructor() : this(
        httpClient = HttpClient.newBuilder()
            .connectTimeout(DEFAULT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build(),
        targets = DEFAULT_TARGETS,
        timeout = DEFAULT_TIMEOUT
    )

    companion object {
        val DEFAULT_TIMEOUT: Duration = Duration.ofSeconds(2)

        val DEFAULT_TARGETS: List<ServiceProbeTarget> = listOf(
            ServiceProbeTarget(
                host = "admin.patrickdd.com",
                upstream = "admin-backend:8080",
                probeUrl = "http://admin-backend:8080/api/v1/public/status"
            ),
            ServiceProbeTarget(
                host = "portfolio.patrickdd.com",
                upstream = "portfolio-backend:8080",
                probeUrl = "http://portfolio-backend:8080/api/v1/status"
            ),
            ServiceProbeTarget(
                host = "statify.patrickdd.com",
                upstream = "statify-backend:8080",
                probeUrl = "http://statify-backend:8080/api/v1/status"
            ),
            ServiceProbeTarget(
                host = "template.patrickdd.com",
                upstream = "template-backend:8080",
                probeUrl = "http://template-backend:8080/api/v1/status"
            )
        )
    }

    fun probeAll(): List<ServiceHealthDto> {
        val futures = targets.map { target ->
            CompletableFuture.supplyAsync { probeTarget(target) }
        }
        return futures.map { it.join() }
    }

    fun probeTarget(target: ServiceProbeTarget): ServiceHealthDto {
        val startNanos = System.nanoTime()
        return try {
            val request = HttpRequest.newBuilder()
                .uri(URI.create(target.probeUrl))
                .timeout(timeout)
                .GET()
                .build()

            val response = httpClient.send(request, HttpResponse.BodyHandlers.discarding())
            val latencyMs = elapsedMillis(startNanos)
            val statusCode = response.statusCode()
            val isUp = statusCode in 200..399

            ServiceHealthDto(
                host = target.host,
                upstream = target.upstream,
                probeUrl = target.probeUrl,
                status = if (isUp) "UP" else "DOWN",
                httpStatus = statusCode,
                latencyMs = latencyMs,
                error = if (isUp) null else "HTTP $statusCode"
            )
        } catch (ex: HttpTimeoutException) {
            ServiceHealthDto(
                host = target.host,
                upstream = target.upstream,
                probeUrl = target.probeUrl,
                status = "DOWN",
                httpStatus = null,
                latencyMs = elapsedMillis(startNanos),
                error = "timeout"
            )
        } catch (ex: ConnectException) {
            ServiceHealthDto(
                host = target.host,
                upstream = target.upstream,
                probeUrl = target.probeUrl,
                status = "DOWN",
                httpStatus = null,
                latencyMs = elapsedMillis(startNanos),
                error = "connection refused"
            )
        } catch (ex: Exception) {
            if (ex is InterruptedException) {
                Thread.currentThread().interrupt()
            }
            val reason = ex.message?.take(120)?.ifBlank { null } ?: ex.javaClass.simpleName
            ServiceHealthDto(
                host = target.host,
                upstream = target.upstream,
                probeUrl = target.probeUrl,
                status = "DOWN",
                httpStatus = null,
                latencyMs = elapsedMillis(startNanos),
                error = reason
            )
        }
    }

    private fun elapsedMillis(startNanos: Long): Long {
        return TimeUnit.NANOSECONDS.toMillis((System.nanoTime() - startNanos).coerceAtLeast(0L))
    }
}
