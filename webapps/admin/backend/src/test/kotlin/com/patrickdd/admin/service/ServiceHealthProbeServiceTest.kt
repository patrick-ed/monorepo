package com.patrickdd.admin.service

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.whenever
import java.net.ConnectException
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.HttpTimeoutException
import java.time.Duration

@ExtendWith(MockitoExtension::class)
class ServiceHealthProbeServiceTest {

    @Mock
    private lateinit var httpClient: HttpClient

    @Mock
    private lateinit var httpResponse: HttpResponse<Void>

    @Test
    fun `default targets include all four internal services`() {
        val hosts = ServiceHealthProbeService.DEFAULT_TARGETS.map { it.host }
        assertEquals(
            listOf(
                "admin.patrickdd.com",
                "portfolio.patrickdd.com",
                "statify.patrickdd.com",
                "template.patrickdd.com"
            ),
            hosts
        )
        assertEquals(Duration.ofSeconds(2), ServiceHealthProbeService.DEFAULT_TIMEOUT)
    }

    @Test
    fun `returns UP with latency when probe responds 200 OK`() {
        whenever(httpResponse.statusCode()).thenReturn(200)
        whenever(httpClient.send(any<HttpRequest>(), any<HttpResponse.BodyHandler<Void>>()))
            .thenReturn(httpResponse)

        val target = ServiceProbeTarget(
            host = "admin.patrickdd.com",
            upstream = "admin-backend:8080",
            probeUrl = "http://admin-backend:8080/api/v1/public/status"
        )
        val service = ServiceHealthProbeService(httpClient, listOf(target))

        val results = service.probeAll()

        assertEquals(1, results.size)
        val res = results[0]
        assertEquals("admin.patrickdd.com", res.host)
        assertEquals("admin-backend:8080", res.upstream)
        assertEquals("UP", res.status)
        assertEquals(200, res.httpStatus)
        assertTrue(res.latencyMs >= 0)
        assertNull(res.error)
    }

    @Test
    fun `returns DOWN when probe responds with 503`() {
        whenever(httpResponse.statusCode()).thenReturn(503)
        whenever(httpClient.send(any<HttpRequest>(), any<HttpResponse.BodyHandler<Void>>()))
            .thenReturn(httpResponse)

        val target = ServiceProbeTarget(
            host = "portfolio.patrickdd.com",
            upstream = "portfolio-backend:8080",
            probeUrl = "http://portfolio-backend:8080/api/v1/status"
        )
        val service = ServiceHealthProbeService(httpClient, listOf(target))

        val res = service.probeTarget(target)

        assertEquals("DOWN", res.status)
        assertEquals(503, res.httpStatus)
        assertEquals("HTTP 503", res.error)
    }

    @Test
    fun `returns DOWN with timeout reason on HttpTimeoutException`() {
        whenever(httpClient.send(any<HttpRequest>(), any<HttpResponse.BodyHandler<Void>>()))
            .thenThrow(HttpTimeoutException("request timed out"))

        val target = ServiceProbeTarget(
            host = "statify.patrickdd.com",
            upstream = "statify-backend:8080",
            probeUrl = "http://statify-backend:8080/api/v1/status"
        )
        val service = ServiceHealthProbeService(httpClient, listOf(target))

        val res = service.probeTarget(target)

        assertEquals("DOWN", res.status)
        assertNull(res.httpStatus)
        assertEquals("timeout", res.error)
        assertTrue(res.latencyMs >= 0)
    }

    @Test
    fun `returns DOWN with connection refused reason on ConnectException`() {
        whenever(httpClient.send(any<HttpRequest>(), any<HttpResponse.BodyHandler<Void>>()))
            .thenThrow(ConnectException("Connection refused"))

        val target = ServiceProbeTarget(
            host = "template.patrickdd.com",
            upstream = "template-backend:8080",
            probeUrl = "http://template-backend:8080/api/v1/status"
        )
        val service = ServiceHealthProbeService(httpClient, listOf(target))

        val res = service.probeTarget(target)

        assertEquals("DOWN", res.status)
        assertNull(res.httpStatus)
        assertEquals("connection refused", res.error)
    }
}
