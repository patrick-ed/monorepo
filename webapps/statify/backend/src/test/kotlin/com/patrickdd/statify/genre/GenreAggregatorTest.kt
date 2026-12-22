package com.patrickdd.statify.genre

import com.patrickdd.statify.genre.cache.ArtistGenreCacheRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class GenreAggregatorTest {

    private val nowEpochSec = 1_700_000_000L
    private val fixedClock: Clock = Clock.fixed(Instant.ofEpochSecond(nowEpochSec), ZoneOffset.UTC)

    @Test
    fun `cache hits skip all upstream sources including valid negative cache entries`() {
        val cache = InMemoryCacheRepository()
        cache.put(
            CachedArtistGenres(
                spotifyArtistId = "artist-1",
                genres = listOf("shoegaze", "dream pop"),
                source = "musicbrainz",
                fetchedAtEpochSec = nowEpochSec - 100,
                expiresAtEpochSec = nowEpochSec + 1000
            )
        )
        cache.put(
            CachedArtistGenres(
                spotifyArtistId = "artist-empty",
                genres = emptyList(),
                source = "none",
                fetchedAtEpochSec = nowEpochSec - 100,
                expiresAtEpochSec = nowEpochSec + 1000
            )
        )

        val primary = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            handler = { listOf("rock", "pop") }
        )
        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(primary),
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(
            listOf(
                ArtistLookupRequest("artist-1", "My Bloody Valentine"),
                ArtistLookupRequest("artist-empty", "Obscure Artist")
            )
        )

        assertEquals(
            mapOf(
                "artist-1" to listOf("shoegaze", "dream pop"),
                "artist-empty" to emptyList()
            ),
            result
        )
        assertEquals(0, primary.invocations.get())
        assertEquals(0, cache.upsertCount.get())
    }

    @Test
    fun `waterfall short-circuits when primary returns at least minGenresForShortCircuit genres`() {
        val cache = InMemoryCacheRepository()
        val primary = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            handler = { listOf("shoegaze", "dream pop") }
        )
        val secondary = FakeGenreSource(
            sourceName = "secondary",
            priority = 20,
            handler = { listOf("noise pop", "indie rock") }
        )

        // Pass sources out of priority order to verify sorting by priority ascending.
        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(secondary, primary),
            hitTtlDays = 30,
            emptyTtlDays = 3,
            maxGenresPerArtist = 5,
            minGenresForShortCircuit = 2,
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(listOf(ArtistLookupRequest("id1", "Slowdive")))

        assertEquals(mapOf("id1" to listOf("shoegaze", "dream pop")), result)
        assertEquals(1, primary.invocations.get())
        assertEquals(0, secondary.invocations.get())

        val cached = cache.getRaw("id1")
        assertEquals(listOf("shoegaze", "dream pop"), cached?.genres)
        assertEquals("primary", cached?.source)
        assertEquals(nowEpochSec, cached?.fetchedAtEpochSec)
        assertEquals(nowEpochSec + 30L * 86_400L, cached?.expiresAtEpochSec)
    }

    @Test
    fun `waterfall queries secondary when primary returns 1 genre and merges distinct genres up to cap`() {
        val cache = InMemoryCacheRepository()
        val primary = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            handler = { listOf("shoegaze") }
        )
        val secondary = FakeGenreSource(
            sourceName = "secondary",
            priority = 20,
            maxGenresPerArtist = 10,
            handler = {
                listOf("shoegaze", "dream pop", "noise pop", "indie rock", "post punk", "alt rock")
            }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(primary, secondary),
            hitTtlDays = 30,
            maxGenresPerArtist = 5,
            minGenresForShortCircuit = 2,
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(listOf(ArtistLookupRequest("id1", "Ride")))

        val expected = listOf("shoegaze", "dream pop", "noise pop", "indie rock", "post punk")
        assertEquals(mapOf("id1" to expected), result)
        assertEquals(1, primary.invocations.get())
        assertEquals(1, secondary.invocations.get())

        val cached = cache.getRaw("id1")
        assertEquals(expected, cached?.genres)
        assertEquals("primary+secondary", cached?.source)
        assertEquals(nowEpochSec + 30L * 86_400L, cached?.expiresAtEpochSec)
    }

    @Test
    fun `waterfall skips disabled primary source`() {
        val cache = InMemoryCacheRepository()
        val primary = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            enabled = false,
            handler = { listOf("should not be used") }
        )
        val secondary = FakeGenreSource(
            sourceName = "secondary",
            priority = 20,
            handler = { listOf("ambient", "electronic") }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(primary, secondary),
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(listOf(ArtistLookupRequest("id1", "Aphex Twin")))

        assertEquals(mapOf("id1" to listOf("ambient", "electronic")), result)
        assertEquals(0, primary.invocations.get())
        assertEquals(1, secondary.invocations.get())
        assertEquals("secondary", cache.getRaw("id1")?.source)
    }

    @Test
    fun `negative caching caches clean empty miss with emptyTtlDays`() {
        val cache = InMemoryCacheRepository()
        val primary = FakeGenreSource(
            sourceName = "musicbrainz",
            priority = 10,
            handler = { emptyList() }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(primary),
            hitTtlDays = 30,
            emptyTtlDays = 3,
            clock = fixedClock
        )

        val firstResult = aggregator.lookupGenres(listOf(ArtistLookupRequest("id-miss", "Unknown Band")))

        assertEquals(mapOf("id-miss" to emptyList<String>()), firstResult)
        assertEquals(1, primary.invocations.get())

        val cached = cache.getRaw("id-miss")
        assertEquals(emptyList<String>(), cached?.genres)
        assertEquals("none", cached?.source)
        assertEquals(nowEpochSec, cached?.fetchedAtEpochSec)
        assertEquals(nowEpochSec + 3L * 86_400L, cached?.expiresAtEpochSec)

        // Subsequent call before expiry should hit negative cache and skip source.
        val secondResult = aggregator.lookupGenres(listOf(ArtistLookupRequest("id-miss", "Unknown Band")))
        assertEquals(mapOf("id-miss" to emptyList<String>()), secondResult)
        assertEquals(1, primary.invocations.get())
    }

    @Test
    fun `upstream error is not cached so transient outages self-heal`() {
        val cache = InMemoryCacheRepository()
        val primary = FakeGenreSource(
            sourceName = "musicbrainz",
            priority = 10,
            handler = { throw RuntimeException("HTTP 503 Service Unavailable") }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(primary),
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(listOf(ArtistLookupRequest("id-err", "Radiohead")))

        assertEquals(mapOf("id-err" to emptyList<String>()), result)
        assertEquals(1, primary.invocations.get())
        assertEquals(0, cache.upsertCount.get())
        assertNull(cache.getRaw("id-err"))
    }

    @Test
    fun `duplicate IDs in single request are deduplicated keeping first non-blank name and all requested IDs appear in output`() {
        val cache = InMemoryCacheRepository()
        val seenRequests = CopyOnWriteArrayList<ArtistLookupRequest>()
        val source = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            handler = { artist ->
                seenRequests.add(artist)
                when (artist.id) {
                    "id1" -> listOf("shoegaze", "dream pop")
                    "id2" -> listOf("post rock", "ambient")
                    else -> emptyList()
                }
            }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(source),
            clock = fixedClock
        )

        val result = aggregator.lookupGenres(
            listOf(
                ArtistLookupRequest("  id1  ", "   "),
                ArtistLookupRequest("id2", "Mogwai"),
                ArtistLookupRequest("id1", "My Bloody Valentine"),
                ArtistLookupRequest("id1", "Duplicate Name"),
                ArtistLookupRequest("id3", "No Genre Artist")
            )
        )

        assertEquals(listOf("id1", "id2", "id3"), result.keys.toList())
        assertEquals(
            mapOf(
                "id1" to listOf("shoegaze", "dream pop"),
                "id2" to listOf("post rock", "ambient"),
                "id3" to emptyList()
            ),
            result
        )
        assertEquals(3, source.invocations.get())
        assertEquals(
            listOf(
                ArtistLookupRequest("id1", "My Bloody Valentine"),
                ArtistLookupRequest("id2", "Mogwai"),
                ArtistLookupRequest("id3", "No Genre Artist")
            ),
            seenRequests
        )
    }

    @Test
    fun `concurrent requests for same artist ID coalesce in-flight and invoke source only once`() {
        val cache = InMemoryCacheRepository()
        val enteredSource = CountDownLatch(1)
        val releaseSource = CountDownLatch(1)

        val source = FakeGenreSource(
            sourceName = "primary",
            priority = 10,
            handler = {
                enteredSource.countDown()
                assertTrue(releaseSource.await(5, TimeUnit.SECONDS), "Timed out waiting to release source")
                listOf("dream pop", "ethereal wave")
            }
        )

        val aggregator = GenreAggregator(
            cacheRepository = cache,
            sources = listOf(source),
            clock = fixedClock
        )

        val executor = Executors.newFixedThreadPool(2)
        try {
            val request = listOf(ArtistLookupRequest("artist-shared", "Cocteau Twins"))

            val future1 = executor.submit<Map<String, List<String>>> {
                aggregator.lookupGenres(request)
            }

            assertTrue(enteredSource.await(5, TimeUnit.SECONDS), "First thread never entered source")

            var thread2Ref: Thread? = null
            val thread2Started = CountDownLatch(1)
            val future2 = executor.submit<Map<String, List<String>>> {
                thread2Ref = Thread.currentThread()
                thread2Started.countDown()
                aggregator.lookupGenres(request)
            }

            assertTrue(thread2Started.await(5, TimeUnit.SECONDS))
            val deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
            while (System.nanoTime() < deadlineNanos) {
                val state = thread2Ref?.state
                if (state == Thread.State.WAITING || state == Thread.State.TIMED_WAITING) {
                    break
                }
                Thread.sleep(5)
            }

            releaseSource.countDown()

            val result1 = future1.get(5, TimeUnit.SECONDS)
            val result2 = future2.get(5, TimeUnit.SECONDS)

            val expected = mapOf("artist-shared" to listOf("dream pop", "ethereal wave"))
            assertEquals(expected, result1)
            assertEquals(expected, result2)
            assertEquals(1, source.invocations.get())
        } finally {
            releaseSource.countDown()
            executor.shutdownNow()
        }
    }

    private class FakeGenreSource(
        override val sourceName: String,
        override val priority: Int,
        private val enabled: Boolean = true,
        maxGenresPerArtist: Int = 5,
        private val handler: (ArtistLookupRequest) -> List<String>
    ) : BaseGenreSource(
        normalizer = GenreNormalizer(),
        requestsPerSecond = 1_000L,
        maxGenresPerArtist = maxGenresPerArtist
    ) {
        val invocations = AtomicInteger(0)

        override fun isEnabled(): Boolean = enabled

        override fun acquireRateLimitToken() {
            // No-op in unit tests.
        }

        override fun fetchRawTags(artist: ArtistLookupRequest): List<String> {
            invocations.incrementAndGet()
            return handler(artist)
        }
    }

    private class InMemoryCacheRepository : ArtistGenreCacheRepository {
        private val entries = ConcurrentHashMap<String, CachedArtistGenres>()
        val upsertCount = AtomicInteger(0)

        fun put(entry: CachedArtistGenres) {
            entries[entry.spotifyArtistId] = entry
        }

        fun getRaw(artistId: String): CachedArtistGenres? = entries[artistId]

        override fun findValidByArtistIds(
            artistIds: Collection<String>,
            nowEpochSec: Long
        ): Map<String, CachedArtistGenres> {
            val result = LinkedHashMap<String, CachedArtistGenres>()
            for (id in artistIds) {
                val entry = entries[id]
                if (entry != null && entry.expiresAtEpochSec > nowEpochSec) {
                    result[id] = entry
                }
            }
            return result
        }

        override fun upsert(entry: CachedArtistGenres) {
            upsertCount.incrementAndGet()
            entries[entry.spotifyArtistId] = entry
        }
    }
}
