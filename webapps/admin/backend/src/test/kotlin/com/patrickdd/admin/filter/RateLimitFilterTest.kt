package com.patrickdd.admin.filter

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse

class RateLimitFilterTest {

    private lateinit var filter: RateLimitFilter

    @BeforeEach
    fun setUp() {
        filter = RateLimitFilter()
    }

    @Test
    fun authPathReturns429WithJsonBodyAndRetryAfterAfter10Requests() {
        repeat(10) {
            val request = MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = "10.0.0.1"
            }
            val response = MockHttpServletResponse()
            val chain = MockFilterChain()

            filter.doFilter(request, response, chain)

            assertEquals(200, response.status)
            assertNotNull(chain.request)
        }

        val blockedRequest = MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
            remoteAddr = "10.0.0.1"
        }
        val blockedResponse = MockHttpServletResponse()
        val blockedChain = MockFilterChain()

        filter.doFilter(blockedRequest, blockedResponse, blockedChain)

        assertEquals(429, blockedResponse.status)
        assertEquals("application/json", blockedResponse.contentType)
        assertEquals("60", blockedResponse.getHeader("Retry-After"))
        assertEquals("""{"error":"Too Many Requests"}""", blockedResponse.contentAsString)
        assertNull(blockedChain.request)
    }

    @Test
    fun cfConnectingIpAndXRealIpGiveDistinctBucketsBehindSameRemoteAddr() {
        val proxyIp = "127.0.0.1"

        // Exhaust auth bucket for client A via CF-Connecting-IP (with whitespace)
        repeat(10) {
            val request = MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("CF-Connecting-IP", "  203.0.113.10  ")
                addHeader("X-Real-IP", "198.51.100.1")
            }
            val response = MockHttpServletResponse()
            filter.doFilter(request, response, MockFilterChain())
            assertEquals(200, response.status)
        }

        // 11th request for client A (trimmed CF-Connecting-IP) is rate limited
        val clientABlocked = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("CF-Connecting-IP", "203.0.113.10")
            },
            clientABlocked,
            MockFilterChain()
        )
        assertEquals(429, clientABlocked.status)

        // Client B behind the same proxy with a different CF-Connecting-IP still succeeds
        val clientBResponse = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("CF-Connecting-IP", "203.0.113.20")
            },
            clientBResponse,
            MockFilterChain()
        )
        assertEquals(200, clientBResponse.status)

        // Client C behind the same proxy identified via X-Real-IP has its own bucket
        repeat(10) {
            val request = MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("X-Real-IP", " 198.51.100.5 ")
            }
            val response = MockHttpServletResponse()
            filter.doFilter(request, response, MockFilterChain())
            assertEquals(200, response.status)
        }

        val clientCBlocked = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("X-Real-IP", "198.51.100.5")
            },
            clientCBlocked,
            MockFilterChain()
        )
        assertEquals(429, clientCBlocked.status)

        // Client D behind the same proxy identified via X-Forwarded-For first IP has its own bucket
        val clientDResponse = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                remoteAddr = proxyIp
                addHeader("X-Forwarded-For", " 192.0.2.42, 10.0.0.2 ")
            },
            clientDResponse,
            MockFilterChain()
        )
        assertEquals(200, clientDResponse.status)
    }

    @Test
    fun nonAuthPathsUseGeneralBucketIndependentlyOfAuthBucket() {
        val clientIp = "203.0.113.99"

        // Exhaust auth bucket (10 requests)
        repeat(10) {
            val request = MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                addHeader("CF-Connecting-IP", clientIp)
            }
            val response = MockHttpServletResponse()
            filter.doFilter(request, response, MockFilterChain())
            assertEquals(200, response.status)
        }

        // Auth path is now blocked
        val authBlocked = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("POST", "/api/v1/auth/login").apply {
                addHeader("CF-Connecting-IP", clientIp)
            },
            authBlocked,
            MockFilterChain()
        )
        assertEquals(429, authBlocked.status)

        // General path still has its full 100-request bucket
        repeat(100) {
            val request = MockHttpServletRequest("GET", "/api/v1/status").apply {
                addHeader("CF-Connecting-IP", clientIp)
            }
            val response = MockHttpServletResponse()
            filter.doFilter(request, response, MockFilterChain())
            assertEquals(200, response.status)
        }

        // 101st general request is rate limited
        val generalBlocked = MockHttpServletResponse()
        filter.doFilter(
            MockHttpServletRequest("GET", "/api/v1/status").apply {
                addHeader("CF-Connecting-IP", clientIp)
            },
            generalBlocked,
            MockFilterChain()
        )
        assertEquals(429, generalBlocked.status)
        assertEquals("60", generalBlocked.getHeader("Retry-After"))
        assertEquals("""{"error":"Too Many Requests"}""", generalBlocked.contentAsString)
    }
}
