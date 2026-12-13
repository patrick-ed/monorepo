package com.patrickdd.portfolio.filter

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse

class RateLimitFilterTest {

    @Test
    fun shouldRateLimitPerRemoteIpIndependently() {
        val filter = RateLimitFilter()

        // Exhaust bucket for IP 1
        repeat(100) {
            val request = MockHttpServletRequest().apply { remoteAddr = "203.0.113.10" }
            val response = MockHttpServletResponse()
            filter.doFilter(request, response, MockFilterChain())
            assertEquals(200, response.status)
        }

        // 101st request from IP 1 should be rejected with 429
        val blockedRequest = MockHttpServletRequest().apply { remoteAddr = "203.0.113.10" }
        val blockedResponse = MockHttpServletResponse()
        filter.doFilter(blockedRequest, blockedResponse, MockFilterChain())
        assertEquals(429, blockedResponse.status)
        assertEquals("Too Many Requests", blockedResponse.contentAsString)

        // Request from a different IP should still succeed
        val otherIpRequest = MockHttpServletRequest().apply { remoteAddr = "203.0.113.20" }
        val otherIpResponse = MockHttpServletResponse()
        filter.doFilter(otherIpRequest, otherIpResponse, MockFilterChain())
        assertEquals(200, otherIpResponse.status)
    }
}
