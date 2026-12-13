package com.patrickdd.portfolio.filter

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import io.github.bucket4j.Bandwidth
import io.github.bucket4j.Bucket
import io.github.bucket4j.Refill
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.time.Duration


@Component
class RateLimitFilter : OncePerRequestFilter() {

    // Bounded in-memory buckets evicted after inactivity to prevent unbounded memory growth
    private val cache: Cache<String, Bucket> = Caffeine.newBuilder()
        .maximumSize(MAX_CACHE_SIZE)
        .expireAfterAccess(Duration.ofMinutes(BUCKET_EXPIRE_AFTER_ACCESS_MINUTES))
        .build()

    companion object {
        private const val CAPACITY = 100L // Maximum amount of tokens a bucket can hold
        private const val REFILL_AMOUNT_TOKENS = 50L // Amount of tokens added back
        private const val REFILL_INTERVAL_SECONDS = 60L // Interval to add tokens
        private const val MAX_CACHE_SIZE = 10_000L
        private const val BUCKET_EXPIRE_AFTER_ACCESS_MINUTES = 10L
    }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain
    ) {
        val ip = request.remoteAddr
        val bucket = cache.get(ip) { createNewBucket() }

        if (bucket.tryConsume(1)) {
            filterChain.doFilter(request, response)
        } else {
            response.status = 429
            response.writer.write("Too Many Requests")
        }
    }

    private fun createNewBucket(): Bucket {
        val limit = Bandwidth.classic(
            CAPACITY,
            Refill.intervally(
                REFILL_AMOUNT_TOKENS,
                Duration.ofSeconds(REFILL_INTERVAL_SECONDS)
            )
        )
        return Bucket.builder()
            .addLimit(limit)
            .build()
    }
}