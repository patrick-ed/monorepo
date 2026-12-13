package com.patrickdd.portfolio.controller

import com.patrickdd.portfolio.dto.PingStatsDto
import com.patrickdd.portfolio.service.PingService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/ping")
class PingController(
    private val pingService: PingService
) {

  @GetMapping
  fun ping(): PingResponse {
    pingService.recordPing()
    return PingResponse("Pong")
  }

  @GetMapping("/stats")
  fun pingStats(): PingStatsDto {
    return pingService.getPingStats()
  }

  data class PingResponse(val response: String)
}
