package com.patrickdd.admin.service

import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class SystemTelemetryServiceTest {

    @TempDir
    lateinit var tempDir: Path

    @Test
    fun collectTelemetryParsesAllPrimaryHostFixtures() {
        val thermalFile = tempDir.resolve("temp").also { Files.writeString(it, "48234\n") }
        val loadavgFile = tempDir.resolve("loadavg").also { Files.writeString(it, "0.42 0.38 0.31 1/234 5678\n") }
        val meminfoFile = tempDir.resolve("meminfo").also {
            Files.writeString(
                it,
                """
                MemTotal:        4194304 kB
                MemFree:         1048576 kB
                MemAvailable:    2097152 kB
                Buffers:          262144 kB
                Cached:           786432 kB
                SwapTotal:       2097152 kB
                SwapFree:        1887436 kB
                """.trimIndent()
            )
        }
        val uptimeFile = tempDir.resolve("uptime").also { Files.writeString(it, "1233138.45 4829102.12\n") }

        val service = SystemTelemetryService(
            thermalPath = thermalFile.toString(),
            thermalFallbackPath = tempDir.resolve("missing_thermal").toString(),
            loadavgPath = loadavgFile.toString(),
            loadavgFallbackPath = tempDir.resolve("missing_loadavg").toString(),
            meminfoPath = meminfoFile.toString(),
            meminfoFallbackPath = tempDir.resolve("missing_meminfo").toString(),
            uptimePath = uptimeFile.toString(),
            uptimeFallbackPath = tempDir.resolve("missing_uptime").toString(),
            diskPath = tempDir.toString()
        )

        val dto = service.collectTelemetry()

        assertNotNull(dto.collectedAt)
        assertTrue(dto.hostname.isNotBlank())
        assertTrue(dto.kernelVersion.isNotBlank())
        assertTrue(dto.cpuCores >= 1)

        assertEquals(48.2, dto.cpuTempCelsius)

        val load = assertNotNull(dto.loadAverage)
        assertEquals(0.42, load.oneMinute)
        assertEquals(0.38, load.fiveMinutes)
        assertEquals(0.31, load.fifteenMinutes)

        val mem = assertNotNull(dto.memory)
        assertEquals(4194304L * 1024L, mem.totalBytes)
        assertEquals(2097152L * 1024L, mem.availableBytes)
        assertEquals(2097152L * 1024L, mem.usedBytes)
        assertEquals(50.0, mem.usedPercent)
        assertEquals(2097152L * 1024L, mem.swapTotalBytes)
        assertEquals(1887436L * 1024L, mem.swapFreeBytes)
        assertEquals((2097152L - 1887436L) * 1024L, mem.swapUsedBytes)
        assertEquals(10.0, mem.swapUsedPercent)

        val disk = assertNotNull(dto.disk)
        assertEquals(tempDir.toString(), disk.path)
        assertTrue(disk.totalBytes > 0L)
        assertEquals(disk.totalBytes - disk.freeBytes, disk.usedBytes)
        assertTrue(disk.usedPercent in 0.0..100.0)

        assertEquals(1233138L, dto.uptimeSeconds)
        assertEquals("14 days, 6 hours, 32 minutes, 18 seconds", dto.uptimeFormatted)
    }

    @Test
    fun collectTelemetryFallsBackToSecondaryPathsWhenPrimaryHostPathsAreMissing() {
        val fallbackThermal = tempDir.resolve("fallback_temp").also { Files.writeString(it, "65700\n") }
        val fallbackLoadavg = tempDir.resolve("fallback_loadavg").also { Files.writeString(it, "1.25 0.90 0.75 2/300 999\n") }
        val fallbackMeminfo = tempDir.resolve("fallback_meminfo").also {
            Files.writeString(
                it,
                """
                MemTotal:        1000000 kB
                MemFree:          200000 kB
                Buffers:          100000 kB
                Cached:           100000 kB
                SwapTotal:             0 kB
                SwapFree:              0 kB
                """.trimIndent()
            )
        }
        val fallbackUptime = tempDir.resolve("fallback_uptime").also { Files.writeString(it, "3661.90 7000.00\n") }

        val service = SystemTelemetryService(
            thermalPath = tempDir.resolve("nonexistent_thermal").toString(),
            thermalFallbackPath = fallbackThermal.toString(),
            loadavgPath = tempDir.resolve("nonexistent_loadavg").toString(),
            loadavgFallbackPath = fallbackLoadavg.toString(),
            meminfoPath = tempDir.resolve("nonexistent_meminfo").toString(),
            meminfoFallbackPath = fallbackMeminfo.toString(),
            uptimePath = tempDir.resolve("nonexistent_uptime").toString(),
            uptimeFallbackPath = fallbackUptime.toString(),
            diskPath = tempDir.toString()
        )

        val dto = service.collectTelemetry()

        assertEquals(65.7, dto.cpuTempCelsius)
        assertEquals(1.25, dto.loadAverage?.oneMinute)

        // When MemAvailable is absent, falls back to MemFree + Buffers + Cached = 400000 kB
        val mem = assertNotNull(dto.memory)
        assertEquals(400000L * 1024L, mem.availableBytes)
        assertEquals(600000L * 1024L, mem.usedBytes)
        assertEquals(60.0, mem.usedPercent)
        assertEquals(0L, mem.swapTotalBytes)
        assertEquals(0.0, mem.swapUsedPercent)

        assertEquals(3661L, dto.uptimeSeconds)
        assertEquals("0 days, 1 hours, 1 minutes, 1 seconds", dto.uptimeFormatted)
    }

    @Test
    fun collectTelemetryHandlesMissingSensorsAndPathsGracefullyWithoutThrowing() {
        val service = SystemTelemetryService(
            thermalPath = tempDir.resolve("missing1").toString(),
            thermalFallbackPath = tempDir.resolve("missing2").toString(),
            loadavgPath = tempDir.resolve("missing3").toString(),
            loadavgFallbackPath = tempDir.resolve("missing4").toString(),
            meminfoPath = tempDir.resolve("missing5").toString(),
            meminfoFallbackPath = tempDir.resolve("missing6").toString(),
            uptimePath = tempDir.resolve("missing7").toString(),
            uptimeFallbackPath = tempDir.resolve("missing8").toString(),
            diskPath = tempDir.resolve("missing_disk").toString()
        )

        val dto = service.collectTelemetry()

        assertNotNull(dto.collectedAt)
        assertNull(dto.cpuTempCelsius)
        assertNull(dto.loadAverage)
        assertNull(dto.memory)
        assertNull(dto.disk)
        assertNull(dto.uptimeSeconds)
        assertNull(dto.uptimeFormatted)
    }

    @Test
    fun collectTelemetryHandlesMalformedSensorFilesGracefully() {
        val badThermal = tempDir.resolve("bad_temp").also { Files.writeString(it, "not-a-number") }
        val badLoadavg = tempDir.resolve("bad_loadavg").also { Files.writeString(it, "only_one_field") }
        val badMeminfo = tempDir.resolve("bad_meminfo").also { Files.writeString(it, "GarbageLineWithoutTotal") }
        val badUptime = tempDir.resolve("bad_uptime").also { Files.writeString(it, "nan 0.0") }

        val service = SystemTelemetryService(
            thermalPath = badThermal.toString(),
            thermalFallbackPath = "",
            loadavgPath = badLoadavg.toString(),
            loadavgFallbackPath = "",
            meminfoPath = badMeminfo.toString(),
            meminfoFallbackPath = "",
            uptimePath = badUptime.toString(),
            uptimeFallbackPath = "",
            diskPath = tempDir.toString()
        )

        val dto = service.collectTelemetry()

        assertNull(dto.cpuTempCelsius)
        assertNull(dto.loadAverage)
        assertNull(dto.memory)
        assertNull(dto.uptimeSeconds)
        assertNull(dto.uptimeFormatted)
        assertNotNull(dto.disk)
    }
}
