package com.patrickdd.portfolio.service

import com.patrickdd.portfolio.dto.PingStatsDto
import com.patrickdd.portfolio.repository.PingStatsRepository
import jakarta.transaction.Transactional
import org.springframework.stereotype.Service
import java.time.Instant

@Service
class PingService(private val pingStatsRepository: PingStatsRepository) {
  companion object {
    const val TOTAL_PINGS = "total_pings"
  }

  @Transactional
  fun recordPing() {
    pingStatsRepository.incrementClicksByIdentifier(TOTAL_PINGS, Instant.now())
  }

  fun getPingStats(): PingStatsDto {
    val stats = pingStatsRepository.findByIdentifier(TOTAL_PINGS)
    return PingStatsDto(
        identifier = stats?.identifier ?: TOTAL_PINGS,
        clicks = stats?.clicks ?: 0,
        lastPing = stats?.lastPing
    )
  }
}
