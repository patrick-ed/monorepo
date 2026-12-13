package com.patrickdd.portfolio.service

import com.patrickdd.portfolio.model.PingStats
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
    val now = Instant.now()
    val updated = pingStatsRepository.incrementClicksByIdentifier(TOTAL_PINGS, now)
    if (updated == 0) {
      pingStatsRepository.save(PingStats(identifier = TOTAL_PINGS, clicks = 1, lastPing = now))
    }
  }

  fun getPingStats(): PingStats {
    return pingStatsRepository.findByIdentifier(TOTAL_PINGS)
        ?: PingStats(identifier = TOTAL_PINGS, clicks = 0, lastPing = null)
  }
}
