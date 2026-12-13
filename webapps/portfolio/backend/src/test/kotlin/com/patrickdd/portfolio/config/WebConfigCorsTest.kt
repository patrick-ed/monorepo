package com.patrickdd.portfolio.config

import com.patrickdd.portfolio.controller.StatusController
import com.patrickdd.portfolio.service.UptimeService
import org.junit.jupiter.api.Test
import org.mockito.Mockito
import org.mockito.kotlin.whenever
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.header
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import kotlin.time.Duration.Companion.seconds

@WebMvcTest(StatusController::class)
@Import(WebConfig::class)
@TestPropertySource(properties = ["app.metadata.environment=test"])
class WebConfigCorsTest {

    @TestConfiguration
    class CorsTestConfig {
        @Bean
        fun uptimeService(): UptimeService = Mockito.mock(UptimeService::class.java)
    }

    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var uptimeService: UptimeService

    @Test
    fun shouldAllowSubdomainOriginPattern() {
        whenever(uptimeService.getUptime()).thenReturn(60.seconds)

        mockMvc.perform(
            get("/api/v1/status")
                .header("Origin", "https://portfolio.patrickdd.com")
        )
            .andExpect(status().isOk)
            .andExpect(header().string("Access-Control-Allow-Origin", "https://portfolio.patrickdd.com"))
    }

    @Test
    fun shouldAllowApexOrigin() {
        whenever(uptimeService.getUptime()).thenReturn(60.seconds)

        mockMvc.perform(
            get("/api/v1/status")
                .header("Origin", "https://patrickdd.com")
        )
            .andExpect(status().isOk)
            .andExpect(header().string("Access-Control-Allow-Origin", "https://patrickdd.com"))
    }

    @Test
    fun shouldRejectDisallowedOriginOnPreflight() {
        mockMvc.perform(
            options("/api/v1/status")
                .header("Origin", "https://evil.example.com")
                .header("Access-Control-Request-Method", "GET")
        )
            .andExpect(status().isForbidden)
            .andExpect(header().doesNotExist("Access-Control-Allow-Origin"))
    }
}
