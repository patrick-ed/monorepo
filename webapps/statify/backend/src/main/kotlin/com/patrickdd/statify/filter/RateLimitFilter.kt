package com.patrickdd.statify.filter

import io.github.bucket4j.Bandwidth
import io.github.bucket4j.Bucket
import io.github.bucket4j.Refill
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap

@Component
class RateLimitFilter @Autowired constructor(
    @Value("\${statify.rate-limit.artist-genres.capacity:$DEFAULT_ARTIST_GENRES_CAPACITY}")
    private val artistGenresCapacity: Long,
    @Value("\${statify.rate-limit.artist-genres.refill-tokens:$DEFAULT_ARTIST_GENRES_REFILL_TOKENS}")
    private val artistGenresRefillTokens: Long,
    @Value("\${statify.rate-limit.artist-genres.refill-interval-seconds:$DEFAULT_ARTIST_GENRES_REFILL_INTERVAL_SECONDS}")
    private val artistGenresRefillIntervalSeconds: Long
) : OncePerRequestFilter() {

    constructor() : this(
        DEFAULT_ARTIST_GENRES_CAPACITY,
        DEFAULT_ARTIST_GENRES_REFILL_TOKENS,
        DEFAULT_ARTIST_GENRES_REFILL_INTERVAL_SECONDS
    )

    // In-memory buckets keyed by "<ip>:<policy>"
    private val cache = ConcurrentHashMap<String, Bucket>()

    companion object {
        private const val CAPACITY = 10L // Maximum amount of tokens a default bucket can hold
        private const val REFILL_AMOUNT_TOKENS = 5L // Amount of tokens added back for default bucket
        private const val REFILL_INTERVAL_SECONDS = 10L // Interval to add tokens for default bucket

        private const val DEFAULT_ARTIST_GENRES_CAPACITY = 30L
        private const val DEFAULT_ARTIST_GENRES_REFILL_TOKENS = 15L
        private const val DEFAULT_ARTIST_GENRES_REFILL_INTERVAL_SECONDS = 10L

        private const val ARTIST_GENRES_PATH_PREFIX = "/api/v1/artist-genres"
        private const val TOO_MANY_REQUESTS_JSON = """{"error":"Too Many Requests"}"""
    }

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain
    ) {
        // Rely on request.remoteAddr rather than parsing raw X-Forwarded-For headers directly.
        // With server.forward-headers-strategy: native, Tomcat's RemoteIpValve rewrites
        // request.remoteAddr from X-Forwarded-For only when the immediate peer is a trusted
        // internal/private proxy (loopback, Docker bridge, RFC1918), preventing IP spoofing
        // by untrusted external callers.
        val ip = request.remoteAddr?.takeIf { it.isNotBlank() } ?: "unknown"
        val isArtistGenres = request.requestURI.orEmpty().startsWith(ARTIST_GENRES_PATH_PREFIX)
        val bucketKey = if (isArtistGenres) "$ip:artist-genres" else "$ip:default"

        val bucket = cache.computeIfAbsent(bucketKey) {
            if (isArtistGenres) {
                createBucket(
                    artistGenresCapacity,
                    artistGenresRefillTokens,
                    artistGenresRefillIntervalSeconds
                )
            } else {
                createBucket(
                    CAPACITY,
                    REFILL_AMOUNT_TOKENS,
                    REFILL_INTERVAL_SECONDS
                )
            }
        }

        if (bucket.tryConsume(1)) {
            filterChain.doFilter(request, response)
        } else {
            response.status = HttpStatus.TOO_MANY_REQUESTS.value()
            response.contentType = MediaType.APPLICATION_JSON_VALUE
            response.writer.write(TOO_MANY_REQUESTS_JSON)
        }
    }

    private fun createBucket(capacity: Long, refillTokens: Long, refillIntervalSeconds: Long): Bucket {
        val limit = Bandwidth.classic(
            capacity.coerceAtLeast(1L),
            Refill.intervally(
                refillTokens.coerceAtLeast(1L),
                Duration.ofSeconds(refillIntervalSeconds.coerceAtLeast(1L))
            )
        )
        return Bucket.builder()
            .addLimit(limit)
            .build()
    }
}