package com.patrickdd.portfolio.service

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
import org.mockito.kotlin.check
import org.mockito.kotlin.eq
import org.mockito.kotlin.never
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
    fun recordPingShouldIncrementClicksWhenRowExists() {
        whenever(pingStatsRepository.incrementClicksByIdentifier(eq("total_pings"), any())).thenReturn(1)

        pingService.recordPing()

        verify(pingStatsRepository).incrementClicksByIdentifier(eq("total_pings"), any())
        verify(pingStatsRepository, never()).save(any())
    }

    @Test
    fun recordPingShouldCreateRowWhenTableIsEmpty() {
        whenever(pingStatsRepository.incrementClicksByIdentifier(eq("total_pings"), any())).thenReturn(0)

        pingService.recordPing()

        verify(pingStatsRepository).save(check {
            assertEquals("total_pings", it.identifier)
            assertEquals(1, it.clicks)
        })
    }

    @Test
    fun getPingStatsShouldReturnDefaultWhenRowIsMissing() {
        whenever(pingStatsRepository.findByIdentifier("total_pings")).thenReturn(null)

        val stats = pingService.getPingStats()

        assertEquals("total_pings", stats.identifier)
        assertEquals(0, stats.clicks)
        assertNull(stats.lastPing)
    }

    @Test
    fun getPingStatsShouldReturnStoredRowWhenPresent() {
        val now = Instant.now()
        val stored = PingStats(identifier = "total_pings", clicks = 42, lastPing = now)
        whenever(pingStatsRepository.findByIdentifier("total_pings")).thenReturn(stored)

        val stats = pingService.getPingStats()

        assertEquals(stored, stats)
    }
}
