package com.patrickdd.portfolio.controller

import com.patrickdd.portfolio.dto.SiteStatsDto
import com.patrickdd.portfolio.service.PingService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/stats")
class StatsController(
    private val pingService: PingService
) {

  @GetMapping
  fun getStats(): SiteStatsDto {
    return pingService.getSiteStats()
  }

  @PostMapping("/visit")
  fun recordVisit(): SiteStatsDto {
    return pingService.recordVisit()
  }
}
