package com.patrickdd.statify.genre

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class BaseGenreSourceTest {

    private val normalizer = GenreNormalizer()
    private val artist = ArtistLookupRequest(id = "artist-1", name = "My Bloody Valentine")

    private class StubGenreSource(
        normalizer: GenreNormalizer,
        requestsPerSecond: Long = 10,
        maxGenresPerArtist: Int = 5,
        private val enabledFlag: Boolean = true,
        private val bypassRateLimit: Boolean = true,
        private val handler: (ArtistLookupRequest, () -> Unit) -> List<String>
    ) : BaseGenreSource(normalizer, requestsPerSecond, maxGenresPerArtist) {
        override val sourceName: String = "stub"
        override val priority: Int = 1

        var fetchCallCount: Int = 0
        var tokenAcquireCount: Int = 0

        override fun isEnabled(): Boolean = enabledFlag

        override fun acquireRateLimitToken() {
            tokenAcquireCount++
            if (!bypassRateLimit) {
                super.acquireRateLimitToken()
            }
        }

        override fun fetchRawTags(artist: ArtistLookupRequest): List<String> {
            fetchCallCount++
            return handler(artist) { acquireRateLimitToken() }
        }
    }

    @Test
    fun `fetchGenres normalizes deduplicates and caps tags on success`() {
        val source = StubGenreSource(normalizer, maxGenresPerArtist = 3) { _, acquire ->
            acquire()
            listOf("Shoegaze", "seen live", "Dream-Pop", "dream  pop", "Noise-Pop", "Indie Rock")
        }

        val result = source.fetchGenres(artist)

        assertTrue(result.succeeded)
        assertEquals("stub", result.source)
        assertEquals(listOf("shoegaze", "dream pop", "noise pop"), result.genres)
        assertEquals(1, source.fetchCallCount)
        assertEquals(1, source.tokenAcquireCount)
    }

    @Test
    fun `fetchGenres returns succeeded true with empty list on clean miss`() {
        val source = StubGenreSource(normalizer) { _, _ -> emptyList() }

        val result = source.fetchGenres(artist)

        assertTrue(result.succeeded)
        assertEquals("stub", result.source)
        assertEquals(emptyList<String>(), result.genres)
    }

    @Test
    fun `fetchGenres skips fetchRawTags and returns succeeded false when disabled`() {
        val source = StubGenreSource(normalizer, enabledFlag = false) { _, _ ->
            listOf("shoegaze")
        }

        val result = source.fetchGenres(artist)

        assertFalse(result.succeeded)
        assertEquals("stub", result.source)
        assertEquals(emptyList<String>(), result.genres)
        assertEquals(0, source.fetchCallCount)
    }

    @Test
    fun `fetchGenres isolates runtime exceptions and returns succeeded false`() {
        val source = StubGenreSource(normalizer) { _, _ ->
            throw IllegalStateException("Upstream 503 Service Unavailable")
        }

        val result = source.fetchGenres(artist)

        assertFalse(result.succeeded)
        assertEquals("stub", result.source)
        assertEquals(emptyList<String>(), result.genres)
    }

    @Test
    fun `fetchGenres restores interrupt flag when InterruptedException occurs`() {
        val source = StubGenreSource(normalizer) { _, _ ->
            throw InterruptedException("simulated interrupt")
        }

        try {
            val result = source.fetchGenres(artist)
            assertFalse(result.succeeded)
            assertTrue(Thread.currentThread().isInterrupted)
        } finally {
            // Clear interrupt status so subsequent tests on this thread are unaffected
            Thread.interrupted()
        }
    }

    @Test
    fun `acquireRateLimitToken enforces configured per-second rate limit and clamps non-positive RPS`() {
        val source = StubGenreSource(
            normalizer = normalizer,
            requestsPerSecond = 0, // Clamped safely to 1 req/s
            bypassRateLimit = false
        ) { _, acquire ->
            acquire()
            acquire()
            listOf("shoegaze")
        }

        val startNanos = System.nanoTime()
        val result = source.fetchGenres(artist)
        val elapsedMillis = (System.nanoTime() - startNanos) / 1_000_000L

        assertTrue(result.succeeded)
        assertEquals(listOf("shoegaze"), result.genres)
        assertEquals(2, source.tokenAcquireCount)
        assertTrue(elapsedMillis >= 800L, "Expected Bucket4j 1 RPS throttle to wait ~1s, but took ${elapsedMillis}ms")
    }
}
