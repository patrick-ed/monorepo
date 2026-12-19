package com.patrickdd.admin.service

import com.patrickdd.admin.controller.ContainerController
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.test.web.client.MockRestServiceServer
import org.springframework.test.web.client.match.MockRestRequestMatchers.method
import org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo
import org.springframework.test.web.client.response.MockRestResponseCreators.withResourceNotFound
import org.springframework.test.web.client.response.MockRestResponseCreators.withServiceUnavailable
import org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import org.springframework.web.client.RestClient
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

class DockerContainerServiceTest {

    private class MutableClock(private var current: Instant) : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId): Clock = this
        override fun instant(): Instant = current
        fun advance(duration: Duration) {
            current = current.plus(duration)
        }
    }

    private fun createServiceWithMockServer(
        clock: Clock = MutableClock(Instant.parse("2026-12-19T12:00:00Z")),
        cacheTtl: Duration = Duration.ofSeconds(10)
    ): Pair<DockerContainerService, MockRestServiceServer> {
        val builder = RestClient.builder().baseUrl("http://docker-socket-proxy:2375")
        val server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build()
        val service = DockerContainerService(builder.build(), clock, cacheTtl)
        return service to server
    }

    @Test
    fun `parses containers, calculates CPU and memory, resolves stacks, and skips stats for exited`() {
        val now = Instant.parse("2026-12-19T12:00:00Z")
        val clock = MutableClock(now)
        val (service, server) = createServiceWithMockServer(clock)

        val containersJson = """
            [
              {
                "Id": "aaa111222333444555666",
                "Names": ["/statify-backend"],
                "Image": "ghcr.io/patrick-ed/monorepo/statify-backend:latest",
                "State": "exited",
                "Status": "Exited (137) 12 minutes ago",
                "Labels": { "com.docker.compose.project": "statify" }
              },
              {
                "Id": "bbb111222333444555666",
                "Names": ["/portfolio-backend"],
                "Image": "ghcr.io/patrick-ed/monorepo/portfolio-backend:latest",
                "State": "running",
                "Status": "Up 14 days",
                "Labels": { "com.docker.compose.project": "portfolio" }
              },
              {
                "Id": "ccc111222333444555666",
                "Names": ["/docker-socket-proxy"],
                "Image": "tecnativa/docker-socket-proxy:latest",
                "State": "restarting",
                "Status": "Restarting (1) 3 seconds ago",
                "Labels": {}
              }
            ]
        """.trimIndent()

        // Started 14d 6h 12m before 2026-12-19T12:00:00Z -> 2026-12-05T05:48:00Z
        val portfolioInspect = """
            {
              "RestartCount": 2,
              "State": {
                "Status": "running",
                "StartedAt": "2026-12-05T05:48:00Z"
              }
            }
        """.trimIndent()

        // CPU: delta=250_000_000, sysDelta=10_000_000_000, online_cpus=4 => (0.025 * 4 * 100) = 10.0%
        // Mem: usage=350 MiB, inactive_file=50 MiB => 300 MiB used, limit=1024 MiB
        val mib = 1024L * 1024L
        val portfolioStats = """
            {
              "cpu_stats": {
                "cpu_usage": { "total_usage": 1250000000 },
                "system_cpu_usage": 20000000000,
                "online_cpus": 4
              },
              "precpu_stats": {
                "cpu_usage": { "total_usage": 1000000000 },
                "system_cpu_usage": 10000000000
              },
              "memory_stats": {
                "usage": ${350L * mib},
                "limit": ${1024L * mib},
                "stats": { "inactive_file": ${50L * mib} }
              }
            }
        """.trimIndent()

        val statifyInspect = """
            {
              "RestartCount": 4,
              "State": {
                "Status": "exited",
                "StartedAt": "0001-01-01T00:00:00Z"
              }
            }
        """.trimIndent()

        val proxyInspect = """
            {
              "RestartCount": 7,
              "State": {
                "Status": "restarting",
                "StartedAt": "2026-12-19T11:59:55Z"
              }
            }
        """.trimIndent()

        // CPU: delta=50_000_000, sysDelta=10_000_000_000, percpu_usage size=2 => (0.005 * 2 * 100) = 1.0%
        // Mem: usage=64 MiB, cache=14 MiB => 50 MiB used, limit=128 MiB
        val proxyStats = """
            {
              "cpu_stats": {
                "cpu_usage": { "total_usage": 550000000, "percpu_usage": [275000000, 275000000] },
                "system_cpu_usage": 50000000000
              },
              "precpu_stats": {
                "cpu_usage": { "total_usage": 500000000 },
                "system_cpu_usage": 40000000000
              },
              "memory_stats": {
                "usage": ${64L * mib},
                "limit": ${128L * mib},
                "stats": { "cache": ${14L * mib} }
              }
            }
        """.trimIndent()

        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(containersJson, MediaType.APPLICATION_JSON))

        // Exited container: inspect is called, stats is NOT called
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/aaa111222333444555666/json"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(statifyInspect, MediaType.APPLICATION_JSON))

        // Running container: inspect + stats
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/bbb111222333444555666/json"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(portfolioInspect, MediaType.APPLICATION_JSON))
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/bbb111222333444555666/stats?stream=false"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(portfolioStats, MediaType.APPLICATION_JSON))

        // Restarting container: inspect + stats
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/ccc111222333444555666/json"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(proxyInspect, MediaType.APPLICATION_JSON))
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/ccc111222333444555666/stats?stream=false"))
            .andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess(proxyStats, MediaType.APPLICATION_JSON))

        val result = service.getContainers()
        server.verify()

        assertEquals(now, result.fetchedAt)
        assertEquals(3, result.containers.size)

        // Sorted by preferred stack order: portfolio, statify, admin
        val portfolio = result.containers[0]
        assertEquals("bbb111222333", portfolio.id)
        assertEquals("portfolio-backend", portfolio.name)
        assertEquals("portfolio", portfolio.stack)
        assertEquals("RUNNING", portfolio.state)
        assertEquals("14d 06h 12m", portfolio.uptime)
        assertEquals(2, portfolio.restarts)
        assertEquals(10.0, portfolio.cpuPercent)
        assertEquals(300L, portfolio.memMb)
        assertEquals(1024L, portfolio.memLimitMb)
        assertNotNull(portfolio.startedAt)

        val statify = result.containers[1]
        assertEquals("statify-backend", statify.name)
        assertEquals("statify", statify.stack)
        assertEquals("EXITED", statify.state)
        assertEquals("Exited (137) 12 minutes ago", statify.uptime)
        assertEquals(4, statify.restarts)
        assertEquals(0.0, statify.cpuPercent)
        assertEquals(0L, statify.memMb)
        assertNull(statify.startedAt)

        val proxy = result.containers[2]
        assertEquals("docker-socket-proxy", proxy.name)
        assertEquals("admin", proxy.stack)
        assertEquals("RESTARTING", proxy.state)
        assertEquals(7, proxy.restarts)
        assertEquals(1.0, proxy.cpuPercent)
        assertEquals(50L, proxy.memMb)
        assertEquals(128L, proxy.memLimitMb)

        assertEquals(3, result.summary.total)
        assertEquals(1, result.summary.running)
        assertEquals(1, result.summary.restarting)
        assertEquals(1, result.summary.exited)
        assertEquals(11.0, result.summary.totalCpuPercent)
        assertEquals(350L, result.summary.totalMemMb)
    }

    @Test
    fun `caches responses for 10 seconds and refreshes after expiry or on forceRefresh`() {
        val clock = MutableClock(Instant.parse("2026-12-19T12:00:00Z"))
        val (service, server) = createServiceWithMockServer(clock, Duration.ofSeconds(10))

        // First fetch
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withSuccess("[]", MediaType.APPLICATION_JSON))

        val first = service.getContainers()
        assertEquals(Instant.parse("2026-12-19T12:00:00Z"), first.fetchedAt)

        // Within TTL (9s later) -> served from cache without additional HTTP request
        clock.advance(Duration.ofSeconds(9))
        val cached = service.getContainers()
        assertEquals(first.fetchedAt, cached.fetchedAt)
        server.verify()
        server.reset()

        // After TTL (2s more = 11s total) -> fetches fresh data
        clock.advance(Duration.ofSeconds(2))
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withSuccess("[]", MediaType.APPLICATION_JSON))

        val refreshed = service.getContainers()
        assertEquals(Instant.parse("2026-12-19T12:00:11Z"), refreshed.fetchedAt)
        server.verify()
        server.reset()

        // forceRefresh=true bypasses cache even 1s later
        clock.advance(Duration.ofSeconds(1))
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withSuccess("[]", MediaType.APPLICATION_JSON))

        val forced = service.getContainers(forceRefresh = true)
        assertEquals(Instant.parse("2026-12-19T12:00:12Z"), forced.fetchedAt)

        server.verify()
    }

    @Test
    fun `throws DockerProxyUnavailableException and controller returns 503 JSON when proxy is unreachable`() {
        val (service, server) = createServiceWithMockServer()

        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withServiceUnavailable())

        assertThrows(DockerProxyUnavailableException::class.java) {
            service.getContainers()
        }
        server.verify()
        server.reset()

        // Verify controller returns HTTP 503 with JSON {"error": "Docker socket proxy unavailable"}
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withServiceUnavailable())

        val mockMvc = MockMvcBuilders.standaloneSetup(ContainerController(service)).build()
        mockMvc.perform(get("/api/v1/containers"))
            .andExpect(status().isServiceUnavailable)
            .andExpect(jsonPath("$.error").value("Docker socket proxy unavailable"))

        server.verify()
    }

    @Test
    fun `gracefully handles missing inspect and stats for an individual container`() {
        val (service, server) = createServiceWithMockServer()

        val containersJson = """
            [
              {
                "Id": "ddd111222333444555666",
                "Names": ["/nginx-proxy"],
                "Image": "nginx:alpine",
                "State": "running",
                "Status": "Up 5 hours",
                "Labels": {}
              }
            ]
        """.trimIndent()

        server.expect(requestTo("http://docker-socket-proxy:2375/containers/json?all=true"))
            .andRespond(withSuccess(containersJson, MediaType.APPLICATION_JSON))
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/ddd111222333444555666/json"))
            .andRespond(withResourceNotFound())
        server.expect(requestTo("http://docker-socket-proxy:2375/containers/ddd111222333444555666/stats?stream=false"))
            .andRespond(withResourceNotFound())

        val result = service.getContainers()
        server.verify()

        assertEquals(1, result.containers.size)
        val nginx = result.containers.first()
        assertEquals("nginx", nginx.stack)
        assertEquals("RUNNING", nginx.state)
        assertEquals("Up 5 hours", nginx.uptime)
        assertEquals(0, nginx.restarts)
        assertEquals(0.0, nginx.cpuPercent)
        assertEquals(0L, nginx.memMb)
        assertEquals(0L, nginx.memLimitMb)
    }

    @Test
    fun `resolves stack from compose label or container name prefix`() {
        assertEquals("portfolio", DockerContainerService.resolveStack(mapOf("com.docker.compose.project" to "Portfolio"), "anything"))
        assertEquals("nginx", DockerContainerService.resolveStack(null, "nginx-proxy"))
        assertEquals("admin", DockerContainerService.resolveStack(emptyMap(), "docker-socket-proxy"))
        assertEquals("custom", DockerContainerService.resolveStack(null, "custom-worker"))
        assertEquals("other", DockerContainerService.resolveStack(null, "standalone"))
    }
}
