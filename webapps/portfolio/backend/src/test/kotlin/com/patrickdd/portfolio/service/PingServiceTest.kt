package com.patrickdd.portfolio.service

import com.patrickdd.portfolio.dto.PingStatsDto
import com.patrickdd.portfolio.dto.SiteStatsDto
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
    fun recordVisitShouldUpsertVisitorsAndReturnSiteStats() {
        whenever(pingStatsRepository.findByIdentifier("total_visitors"))
            .thenReturn(PingStats(id = 2, identifier = "total_visitors", clicks = 5, lastPing = Instant.now()))
        whenever(pingStatsRepository.findByIdentifier("total_pings"))
            .thenReturn(PingStats(id = 1, identifier = "total_pings", clicks = 12, lastPing = Instant.now()))

        val stats = pingService.recordVisit()

        verify(pingStatsRepository).incrementClicksByIdentifier(eq("total_visitors"), any())
        assertEquals(SiteStatsDto(visitors = 5, pings = 12), stats)
    }

    @Test
    fun getSiteStatsShouldDefaultToZeroWhenRowsMissing() {
        whenever(pingStatsRepository.findByIdentifier("total_visitors")).thenReturn(null)
        whenever(pingStatsRepository.findByIdentifier("total_pings")).thenReturn(null)

        val stats = pingService.getSiteStats()

        assertEquals(SiteStatsDto(visitors = 0, pings = 0), stats)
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
