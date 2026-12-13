package com.patrickdd.portfolio.repository

import com.patrickdd.portfolio.model.PingStats
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository

import java.time.Instant
@Repository
interface PingStatsRepository : JpaRepository<PingStats, Long> {

  fun findByIdentifier(identifier: String): PingStats?

  @Modifying
  @Query(
      value = """
          INSERT INTO ping_stats (identifier, clicks, last_ping)
          VALUES (:identifier, 1, :lastPing)
          ON CONFLICT (identifier)
          DO UPDATE SET clicks = ping_stats.clicks + 1, last_ping = EXCLUDED.last_ping
      """,
      nativeQuery = true
  )
  fun incrementClicksByIdentifier(identifier: String, lastPing: Instant)
}
