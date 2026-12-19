package com.patrickdd.admin.service

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class NginxLogParserServiceTest {

    private val objectMapper = ObjectMapper()
    private val fixedNow = Instant.parse("2026-12-19T16:40:00Z")
    private val fixedClock = Clock.fixed(fixedNow, ZoneOffset.UTC)

    @Test
    fun `returns logVolumeAvailable false when log file does not exist`(@TempDir tempDir: Path) {
        val missingPath = tempDir.resolve("does-not-exist.log").toString()
        val service = NginxLogParserService(missingPath, objectMapper, fixedClock)

        val result = service.parseLogs()

        assertFalse(result.logVolumeAvailable)
        assertEquals(missingPath, result.logSourcePath)
        assertTrue(result.trafficByHost.isEmpty())
        assertTrue(result.recentErrors.isEmpty())
    }

    @Test
    fun `aggregates 15m and 1h windows per host and ignores older entries`(@TempDir tempDir: Path) {
        val logFile = tempDir.resolve("access.log")
        val lines = listOf(
            // Within 15m (16:35:00Z)
            """{"time":"2026-12-19T16:35:00+00:00","host":"admin.patrickdd.com","method":"GET","uri":"/api/v1/public/status","status":200,"request_time":0.012,"upstream":"admin-backend:8080"}""",
            """{"time":"2026-12-19T16:38:00+00:00","host":"admin.patrickdd.com","method":"GET","uri":"/api/v1/secret","status":401,"request_time":0.007,"upstream":"admin-backend:8080"}""",
            """{"time":"2026-12-19T16:39:30+00:00","host":"Statify.PatrickDD.com:443","method":"POST","uri":"/api/v1/sync","status":502,"request_time":2.004,"upstream":"statify-backend:8080"}""",
            // Between 15m and 1h (16:00:00Z)
            """{"time":"2026-12-19T16:00:00+00:00","host":"admin.patrickdd.com","method":"GET","uri":"/","status":200,"request_time":0.005,"upstream":"admin-frontend:80"}""",
            """{"time":"2026-12-19T16:05:00+00:00","host":"statify.patrickdd.com","method":"GET","uri":"/missing","status":404,"request_time":0.003,"upstream":"statify-frontend:80"}""",
            // Older than 1h (15:30:00Z) -> must be excluded
            """{"time":"2026-12-19T15:30:00+00:00","host":"admin.patrickdd.com","method":"GET","uri":"/old","status":500,"request_time":0.500,"upstream":"admin-backend:8080"}"""
        )
        Files.write(logFile, lines)

        val service = NginxLogParserService(logFile.toString(), objectMapper, fixedClock)
        val result = service.parseLogs()

        assertTrue(result.logVolumeAvailable)
        assertEquals(2, result.trafficByHost.size)

        val adminStats = result.trafficByHost.first { it.host == "admin.patrickdd.com" }
        assertEquals(2, adminStats.window15m.total)
        assertEquals(1, adminStats.window15m.status2xx)
        assertEquals(1, adminStats.window15m.status4xx)
        assertEquals(0, adminStats.window15m.status5xx)

        assertEquals(3, adminStats.window1h.total)
        assertEquals(2, adminStats.window1h.status2xx)
        assertEquals(1, adminStats.window1h.status4xx)
        assertEquals(0, adminStats.window1h.status5xx)

        val statifyStats = result.trafficByHost.first { it.host == "statify.patrickdd.com" }
        assertEquals(1, statifyStats.window15m.total)
        assertEquals(1, statifyStats.window15m.status5xx)
        assertEquals(2, statifyStats.window1h.total)
        assertEquals(1, statifyStats.window1h.status4xx)
        assertEquals(1, statifyStats.window1h.status5xx)

        // Recent errors sorted newest first (only 4xx/5xx within 1h)
        assertEquals(3, result.recentErrors.size)
        assertEquals(502, result.recentErrors[0].status)
        assertEquals("statify.patrickdd.com", result.recentErrors[0].host)
        assertEquals(2004L, result.recentErrors[0].requestTimeMs)
        assertEquals(401, result.recentErrors[1].status)
        assertEquals(404, result.recentErrors[2].status)
    }

    @Test
    fun `gracefully ignores malformed and non-JSON log lines`(@TempDir tempDir: Path) {
        val logFile = tempDir.resolve("access.log")
        val lines = listOf(
            "127.0.0.1 - - [19/Dec/2026:16:35:00 +0000] \"GET / HTTP/1.1\" 200 123",
            "{not valid json",
            """{"time":"bad-ts","host":"portfolio.patrickdd.com","status":200}""",
            """{"time":"2026-12-19T16:39:00+00:00","host":"","status":200}""",
            """{"time":"2026-12-19T16:39:00+00:00","host":"portfolio.patrickdd.com","method":"GET","uri":"/api/v1/status","status":200,"request_time":0.018,"upstream":"portfolio-backend:8080"}"""
        )
        Files.write(logFile, lines)

        val service = NginxLogParserService(logFile.toString(), objectMapper, fixedClock)
        val result = service.parseLogs()

        assertTrue(result.logVolumeAvailable)
        assertEquals(1, result.trafficByHost.size)
        assertEquals("portfolio.patrickdd.com", result.trafficByHost[0].host)
        assertEquals(1, result.trafficByHost[0].window15m.total)
        assertEquals(1, result.trafficByHost[0].window15m.status2xx)
    }

    @Test
    fun `respects bounded tail size and caps recent errors`(@TempDir tempDir: Path) {
        val logFile = tempDir.resolve("access.log")
        val lines = (1..25).map { idx ->
            val sec = idx.toString().padStart(2, '0')
            """{"time":"2026-12-19T16:39:$sec+00:00","host":"template.patrickdd.com","method":"GET","uri":"/err/$idx","status":500,"request_time":0.050,"upstream":"template-backend:8080"}"""
        }
        Files.write(logFile, lines)

        // Small tail buffer so earlier lines are truncated and first partial line is skipped cleanly
        val service = NginxLogParserService(
            logFilePath = logFile.toString(),
            objectMapper = objectMapper,
            clock = fixedClock,
            maxTailBytes = 1200L,
            maxRecentErrors = 5
        )
        val result = service.parseLogs()

        assertTrue(result.logVolumeAvailable)
        assertEquals(5, result.recentErrors.size)
        // Newest entry (/err/25) should be first
        assertEquals("/err/25", result.recentErrors[0].path)
        assertEquals("/err/21", result.recentErrors[4].path)
        // Total parsed count must be less than 25 due to 1200-byte tail bound
        val total = result.trafficByHost.first().window15m.total
        assertTrue(total in 5..12, "Expected bounded tail count between 5 and 12, got $total")
    }
}
