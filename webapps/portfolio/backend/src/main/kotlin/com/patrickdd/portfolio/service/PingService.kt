package com.patrickdd.portfolio.service

import com.patrickdd.portfolio.dto.PingStatsDto
import com.patrickdd.portfolio.dto.SiteStatsDto
import com.patrickdd.portfolio.repository.PingStatsRepository
import jakarta.transaction.Transactional
import org.springframework.stereotype.Service
import java.time.Instant

@Service
class PingService(private val pingStatsRepository: PingStatsRepository) {
  companion object {
    const val TOTAL_PINGS = "total_pings"
    const val TOTAL_VISITORS = "total_visitors"
  }

  @Transactional
  fun recordPing() {
    pingStatsRepository.incrementClicksByIdentifier(TOTAL_PINGS, Instant.now())
  }

  @Transactional
  fun recordVisit(): SiteStatsDto {
    pingStatsRepository.incrementClicksByIdentifier(TOTAL_VISITORS, Instant.now())
    return getSiteStats()
  }

  fun getPingStats(): PingStatsDto {
    val stats = pingStatsRepository.findByIdentifier(TOTAL_PINGS)
    return PingStatsDto(
        identifier = stats?.identifier ?: TOTAL_PINGS,
        clicks = stats?.clicks ?: 0,
        lastPing = stats?.lastPing
    )
  }

  fun getSiteStats(): SiteStatsDto {
    val visitors = pingStatsRepository.findByIdentifier(TOTAL_VISITORS)?.clicks ?: 0
    val pings = pingStatsRepository.findByIdentifier(TOTAL_PINGS)?.clicks ?: 0
    return SiteStatsDto(visitors = visitors, pings = pings)
  }
}
