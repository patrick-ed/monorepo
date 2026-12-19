package com.patrickdd.admin.filter

import io.github.bucket4j.Bandwidth
import jakarta.servlet.http.HttpServletRequest
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.util.concurrent.ConcurrentHashMap
import io.github.bucket4j.Bucket
import io.github.bucket4j.Refill
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletResponse
import java.time.Duration


@Component
class RateLimitFilter : OncePerRequestFilter() {

    // In-memory buckets
    private val cache = ConcurrentHashMap<String, Bucket>()

    companion object {
        private const val AUTH_PATH_PREFIX = "/api/v1/auth/"

        private const val GENERAL_CAPACITY = 100L // Maximum amount of tokens a general bucket can hold
        private const val GENERAL_REFILL_AMOUNT_TOKENS = 50L // Amount of tokens added back for general bucket

        private const val AUTH_CAPACITY = 10L // Maximum amount of tokens an auth bucket can hold
        private const val AUTH_REFILL_AMOUNT_TOKENS = 5L // Amount of tokens added back for auth bucket

        private const val REFILL_INTERVAL_SECONDS = 60L // Interval to add tokens
    }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain
    ) {
        val clientIp = resolveClientIp(request)
        val isAuthPath = request.requestURI.orEmpty().startsWith(AUTH_PATH_PREFIX)
        val bucketKey = if (isAuthPath) "auth:$clientIp" else "general:$clientIp"
        val bucket = cache.computeIfAbsent(bucketKey) {
            if (isAuthPath) {
                createNewBucket(AUTH_CAPACITY, AUTH_REFILL_AMOUNT_TOKENS)
            } else {
                createNewBucket(GENERAL_CAPACITY, GENERAL_REFILL_AMOUNT_TOKENS)
            }
        }

        if (bucket.tryConsume(1)) {
            filterChain.doFilter(request, response)
        } else {
            response.status = 429
            response.contentType = "application/json"
            response.setHeader("Retry-After", REFILL_INTERVAL_SECONDS.toString())
            response.writer.write("""{"error":"Too Many Requests"}""")
        }
    }

    private fun resolveClientIp(request: HttpServletRequest): String {
        val cfConnectingIp = request.getHeader("CF-Connecting-IP")?.trim()?.takeIf { it.isNotEmpty() }
        if (cfConnectingIp != null) return cfConnectingIp

        val xRealIp = request.getHeader("X-Real-IP")?.trim()?.takeIf { it.isNotEmpty() }
        if (xRealIp != null) return xRealIp

        val xForwardedFor = request.getHeader("X-Forwarded-For")
            ?.split(",")
            ?.map { it.trim() }
            ?.firstOrNull { it.isNotEmpty() }
        if (xForwardedFor != null) return xForwardedFor

        return request.remoteAddr?.trim().orEmpty()
    }

    private fun createNewBucket(capacity: Long, refillTokens: Long): Bucket {
        val limit = Bandwidth.classic(
            capacity,
            Refill.intervally(
                refillTokens,
                Duration.ofSeconds(REFILL_INTERVAL_SECONDS)
            )
        )
        return Bucket.builder()
            .addLimit(limit)
            .build()
    }
}