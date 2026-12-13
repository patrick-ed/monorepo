package com.patrickdd.portfolio.service

import com.patrickdd.portfolio.dto.PingStatsDto
import com.patrickdd.portfolio.model.PingStats
import com.patrickdd.portfolio.repository.PingStatsRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.mockito.InjectMocks
import org.mockito.Mock
import org.mockito.junit.jupiter.MockitoExtension
import org.mockito.kotlin.any
import org.mockito.kotlin.eq
import org.mockito.kotlin.verify
import org.mockito.kotlin.whenever
import java.time.Instant

@ExtendWith(MockitoExtension::class)
class PingServiceTest {

    @Mock
    private lateinit var pingStatsRepository: PingStatsRepository

    @InjectMocks
    private lateinit var pingService: PingService

    @Test
    fun recordPingShouldUpsertClicksAndSetTimestamp() {
        pingService.recordPing()

        verify(pingStatsRepository).incrementClicksByIdentifier(eq("total_pings"), any())
    }

    @Test
    fun getPingStatsShouldReturnDefaultDtoWhenRowIsMissing() {
        whenever(pingStatsRepository.findByIdentifier("total_pings")).thenReturn(null)

        val stats = pingService.getPingStats()

        assertEquals(PingStatsDto(identifier = "total_pings", clicks = 0, lastPing = null), stats)
        assertNull(stats.lastPing)
    }

    @Test
    fun getPingStatsShouldMapStoredEntityToDtoWhenPresent() {
        val now = Instant.now()
        val stored = PingStats(id = 7, identifier = "total_pings", clicks = 42, lastPing = now)
        whenever(pingStatsRepository.findByIdentifier("total_pings")).thenReturn(stored)

        val stats = pingService.getPingStats()

        assertEquals(PingStatsDto(identifier = "total_pings", clicks = 42, lastPing = now), stats)
    }
}
