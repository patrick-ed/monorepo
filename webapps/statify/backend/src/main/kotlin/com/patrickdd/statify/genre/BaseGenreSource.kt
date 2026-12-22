package com.patrickdd.statify.genre

import io.github.bucket4j.Bandwidth
import io.github.bucket4j.Bucket
import io.github.bucket4j.Refill
import org.slf4j.LoggerFactory
import java.time.Duration

abstract class BaseGenreSource(
    private val normalizer: GenreNormalizer,
    requestsPerSecond: Long,
    private val maxGenresPerArtist: Int = 5
) {
    private val logger = LoggerFactory.getLogger(javaClass)

    private val bucket: Bucket = run {
        val rps = maxOf(1L, requestsPerSecond)
        val bandwidth = Bandwidth.classic(
            rps,
            Refill.greedy(rps, Duration.ofSeconds(1))
        )
        Bucket.builder()
            .addLimit(bandwidth)
            .build()
    }

    abstract val sourceName: String
    abstract val priority: Int

    open fun isEnabled(): Boolean = true

    protected open fun acquireRateLimitToken() {
        bucket.asBlocking().consume(1)
    }

    open fun fetchGenres(artist: ArtistLookupRequest): GenreFetchResult {
        if (!isEnabled()) {
            return GenreFetchResult(emptyList(), sourceName, succeeded = false)
        }
        return try {
            val rawTags = fetchRawTags(artist)
            val normalized = normalizer.normalizeAndCap(rawTags, maxGenresPerArtist)
            GenreFetchResult(normalized, sourceName, succeeded = true)
        } catch (ex: InterruptedException) {
            Thread.currentThread().interrupt()
            logger.warn(
                "Genre fetch interrupted for source '{}' artist '{}' ({})",
                sourceName,
                artist.name,
                artist.id,
                ex
            )
            GenreFetchResult(emptyList(), sourceName, succeeded = false)
        } catch (ex: Exception) {
            logger.warn(
                "Genre fetch failed for source '{}' artist '{}' ({}): {}",
                sourceName,
                artist.name,
                artist.id,
                ex.message,
                ex
            )
            GenreFetchResult(emptyList(), sourceName, succeeded = false)
        }
    }

    protected abstract fun fetchRawTags(artist: ArtistLookupRequest): List<String>
}
