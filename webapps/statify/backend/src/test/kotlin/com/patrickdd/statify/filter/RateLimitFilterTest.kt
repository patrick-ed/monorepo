package com.patrickdd.statify.filter

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.springframework.boot.test.context.runner.ApplicationContextRunner
import org.springframework.http.MediaType
import org.springframework.mock.web.MockFilterChain
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse

class RateLimitFilterTest {

    private fun sendRequest(
        filter: RateLimitFilter,
        method: String = "GET",
        uri: String,
        remoteAddr: String = "203.0.113.10",
        headers: Map<String, String> = emptyMap()
    ): Pair<MockHttpServletResponse, MockFilterChain> {
        val request = MockHttpServletRequest(method, uri).apply {
            this.remoteAddr = remoteAddr
            headers.forEach { (name, value) -> addHeader(name, value) }
        }
        val response = MockHttpServletResponse()
        val filterChain = MockFilterChain()
        filter.doFilter(request, response, filterChain)
        return response to filterChain
    }

    @Test
    fun `default endpoint allows 10 requests then returns 429 JSON on 11th`() {
        val filter = RateLimitFilter()

        repeat(10) {
            val (response, chain) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = "203.0.113.10")
            assertEquals(200, response.status)
            assertNotNull(chain.request)
        }

        val (blockedResponse, blockedChain) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = "203.0.113.10")
        assertEquals(429, blockedResponse.status)
        assertEquals(MediaType.APPLICATION_JSON_VALUE, blockedResponse.contentType)
        assertEquals("""{"error":"Too Many Requests"}""", blockedResponse.contentAsString)
        assertNull(blockedChain.request)
    }

    @Test
    fun `artist-genres endpoint allows default burst of 30 requests then returns 429 on 31st`() {
        val filter = RateLimitFilter()

        repeat(30) {
            val (response, chain) = sendRequest(
                filter,
                method = "POST",
                uri = "/api/v1/artist-genres",
                remoteAddr = "203.0.113.20"
            )
            assertEquals(200, response.status)
            assertNotNull(chain.request)
        }

        val (blockedResponse, blockedChain) = sendRequest(
            filter,
            method = "POST",
            uri = "/api/v1/artist-genres",
            remoteAddr = "203.0.113.20"
        )
        assertEquals(429, blockedResponse.status)
        assertEquals(MediaType.APPLICATION_JSON_VALUE, blockedResponse.contentType)
        assertEquals("""{"error":"Too Many Requests"}""", blockedResponse.contentAsString)
        assertNull(blockedChain.request)
    }

    @Test
    fun `artist-genres endpoint honors configured capacity via Spring properties`() {
        ApplicationContextRunner()
            .withUserConfiguration(RateLimitFilter::class.java)
            .withPropertyValues(
                "statify.rate-limit.artist-genres.capacity=4",
                "statify.rate-limit.artist-genres.refill-tokens=2",
                "statify.rate-limit.artist-genres.refill-interval-seconds=10"
            )
            .run { context ->
                val filter = context.getBean(RateLimitFilter::class.java)

                repeat(4) {
                    val (response, chain) = sendRequest(
                        filter,
                        method = "POST",
                        uri = "/api/v1/artist-genres",
                        remoteAddr = "203.0.113.30"
                    )
                    assertEquals(200, response.status)
                    assertNotNull(chain.request)
                }

                val (blockedResponse, blockedChain) = sendRequest(
                    filter,
                    method = "POST",
                    uri = "/api/v1/artist-genres",
                    remoteAddr = "203.0.113.30"
                )
                assertEquals(429, blockedResponse.status)
                assertEquals(MediaType.APPLICATION_JSON_VALUE, blockedResponse.contentType)
                assertEquals("""{"error":"Too Many Requests"}""", blockedResponse.contentAsString)
                assertNull(blockedChain.request)
            }
    }

    @Test
    fun `Spring wiring falls back to safe default burst of 30 when properties are unset`() {
        ApplicationContextRunner()
            .withUserConfiguration(RateLimitFilter::class.java)
            .run { context ->
                val filter = context.getBean(RateLimitFilter::class.java)

                repeat(30) {
                    val (response, chain) = sendRequest(
                        filter,
                        method = "POST",
                        uri = "/api/v1/artist-genres",
                        remoteAddr = "203.0.113.31"
                    )
                    assertEquals(200, response.status)
                    assertNotNull(chain.request)
                }

                val (blockedResponse, blockedChain) = sendRequest(
                    filter,
                    method = "POST",
                    uri = "/api/v1/artist-genres",
                    remoteAddr = "203.0.113.31"
                )
                assertEquals(429, blockedResponse.status)
                assertNull(blockedChain.request)
            }
    }

    @Test
    fun `separate IPs receive separate buckets`() {
        val filter = RateLimitFilter()

        repeat(10) {
            val (response, _) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = "198.51.100.1")
            assertEquals(200, response.status)
        }
        val (blockedIp1, _) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = "198.51.100.1")
        assertEquals(429, blockedIp1.status)

        val (allowedIp2, chainIp2) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = "198.51.100.2")
        assertEquals(200, allowedIp2.status)
        assertNotNull(chainIp2.request)

        repeat(30) {
            val (response, _) = sendRequest(
                filter,
                method = "POST",
                uri = "/api/v1/artist-genres",
                remoteAddr = "198.51.100.1"
            )
            assertEquals(200, response.status)
        }
        val (blockedGenresIp1, _) = sendRequest(
            filter,
            method = "POST",
            uri = "/api/v1/artist-genres",
            remoteAddr = "198.51.100.1"
        )
        assertEquals(429, blockedGenresIp1.status)

        val (allowedGenresIp2, chainGenresIp2) = sendRequest(
            filter,
            method = "POST",
            uri = "/api/v1/artist-genres",
            remoteAddr = "198.51.100.2"
        )
        assertEquals(200, allowedGenresIp2.status)
        assertNotNull(chainGenresIp2.request)
    }

    @Test
    fun `artist-genres and status endpoints from the same IP have separate buckets`() {
        val filter = RateLimitFilter()
        val ipA = "198.51.100.5"
        val ipB = "198.51.100.6"

        // Exhaust artist-genres for ipA, then verify /api/v1/status still has its full 10-request bucket
        repeat(30) {
            val (response, _) = sendRequest(filter, method = "POST", uri = "/api/v1/artist-genres", remoteAddr = ipA)
            assertEquals(200, response.status)
        }
        assertEquals(
            429,
            sendRequest(filter, method = "POST", uri = "/api/v1/artist-genres", remoteAddr = ipA).first.status
        )

        repeat(10) {
            val (response, chain) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = ipA)
            assertEquals(200, response.status)
            assertNotNull(chain.request)
        }
        assertEquals(429, sendRequest(filter, uri = "/api/v1/status", remoteAddr = ipA).first.status)

        // Exhaust /api/v1/status for ipB, then verify /api/v1/artist-genres is still allowed
        repeat(10) {
            val (response, _) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = ipB)
            assertEquals(200, response.status)
        }
        assertEquals(429, sendRequest(filter, uri = "/api/v1/status", remoteAddr = ipB).first.status)

        val (genresResponse, genresChain) = sendRequest(
            filter,
            method = "POST",
            uri = "/api/v1/artist-genres",
            remoteAddr = ipB
        )
        assertEquals(200, genresResponse.status)
        assertNotNull(genresChain.request)
    }

    @Test
    fun `spoofed X-Forwarded-For header does not bypass bucket when remoteAddr is unchanged`() {
        val filter = RateLimitFilter()
        val clientIp = "198.51.100.50"

        repeat(10) {
            val (response, _) = sendRequest(filter, uri = "/api/v1/status", remoteAddr = clientIp)
            assertEquals(200, response.status)
        }

        val (spoofedDefault1, chain1) = sendRequest(
            filter,
            uri = "/api/v1/status",
            remoteAddr = clientIp,
            headers = mapOf("X-Forwarded-For" to "1.2.3.4")
        )
        assertEquals(429, spoofedDefault1.status)
        assertNull(chain1.request)

        val (spoofedDefault2, chain2) = sendRequest(
            filter,
            uri = "/api/v1/status",
            remoteAddr = clientIp,
            headers = mapOf("X-Forwarded-For" to "5.6.7.8, 9.10.11.12")
        )
        assertEquals(429, spoofedDefault2.status)
        assertNull(chain2.request)

        repeat(30) {
            val (response, _) = sendRequest(
                filter,
                method = "POST",
                uri = "/api/v1/artist-genres",
                remoteAddr = clientIp
            )
            assertEquals(200, response.status)
        }

        val (spoofedGenres, chainGenres) = sendRequest(
            filter,
            method = "POST",
            uri = "/api/v1/artist-genres",
            remoteAddr = clientIp,
            headers = mapOf("X-Forwarded-For" to "8.8.8.8")
        )
        assertEquals(429, spoofedGenres.status)
        assertNull(chainGenres.request)
    }
}
