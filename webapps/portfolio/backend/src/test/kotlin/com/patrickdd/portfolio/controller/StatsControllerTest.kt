package com.patrickdd.portfolio.controller

import com.patrickdd.portfolio.dto.SiteStatsDto
import com.patrickdd.portfolio.service.PingService
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status

@WebMvcTest(StatsController::class)
class StatsControllerTest {

    @TestConfiguration
    class ControllerTestConfig {
        @Bean
        fun pingService(): PingService = Mockito.mock(PingService::class.java)
    }

    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var pingService: PingService

    @Test
    fun getStatsShouldReturnVisitorsAndPings() {
        whenever(pingService.getSiteStats()).thenReturn(SiteStatsDto(visitors = 312, pings = 1428))

        mockMvc.perform(get("/api/v1/stats"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.visitors").value(312))
            .andExpect(jsonPath("$.pings").value(1428))
    }

    @Test
    fun recordVisitShouldIncrementAndReturnUpdatedStats() {
        whenever(pingService.recordVisit()).thenReturn(SiteStatsDto(visitors = 313, pings = 1428))

        mockMvc.perform(post("/api/v1/stats/visit"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.visitors").value(313))
            .andExpect(jsonPath("$.pings").value(1428))
    }
}
