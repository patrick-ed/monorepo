package com.patrickdd.statify.genre.cache

import com.fasterxml.jackson.databind.ObjectMapper
import com.patrickdd.statify.genre.CachedArtistGenres
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class SqliteArtistGenreCacheRepositoryTest {

    private val objectMapper = ObjectMapper()

    @Test
    fun `returns valid hit before expiry`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("genres.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        val entry = CachedArtistGenres(
            spotifyArtistId = "artist-1",
            genres = listOf("shoegaze", "dream pop"),
            source = "musicbrainz",
            fetchedAtEpochSec = 1_000L,
            expiresAtEpochSec = 2_000L
        )
        repository.upsert(entry)

        val result = repository.findValidByArtistIds(listOf("artist-1"), nowEpochSec = 1_500L)

        assertEquals(mapOf("artist-1" to entry), result)
    }

    @Test
    fun `ignores expired entries at and after expiry timestamp`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("genres.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        repository.upsert(
            CachedArtistGenres(
                spotifyArtistId = "artist-expired",
                genres = listOf("indie rock"),
                source = "musicbrainz",
                fetchedAtEpochSec = 1_000L,
                expiresAtEpochSec = 2_000L
            )
        )

        assertTrue(repository.findValidByArtistIds(listOf("artist-expired"), nowEpochSec = 2_000L).isEmpty())
        assertTrue(repository.findValidByArtistIds(listOf("artist-expired"), nowEpochSec = 2_500L).isEmpty())
    }

    @Test
    fun `caches and returns empty genre list before expiry for negative caching`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("genres.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        val emptyEntry = CachedArtistGenres(
            spotifyArtistId = "artist-empty",
            genres = emptyList(),
            source = "musicbrainz",
            fetchedAtEpochSec = 1_000L,
            expiresAtEpochSec = 1_000L + 3 * 86_400L
        )
        repository.upsert(emptyEntry)

        val validResult = repository.findValidByArtistIds(listOf("artist-empty"), nowEpochSec = 1_500L)
        assertEquals(1, validResult.size)
        assertEquals(emptyEntry, validResult["artist-empty"])
        assertTrue(validResult.getValue("artist-empty").genres.isEmpty())

        val expiredResult = repository.findValidByArtistIds(
            listOf("artist-empty"),
            nowEpochSec = emptyEntry.expiresAtEpochSec + 1
        )
        assertTrue(expiredResult.isEmpty())
    }

    @Test
    fun `upsert updates existing row in place`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("genres.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        repository.upsert(
            CachedArtistGenres(
                spotifyArtistId = "artist-1",
                genres = emptyList(),
                source = "musicbrainz",
                fetchedAtEpochSec = 1_000L,
                expiresAtEpochSec = 1_500L
            )
        )

        val updated = CachedArtistGenres(
            spotifyArtistId = "artist-1",
            genres = listOf("ambient", "electronic"),
            source = "musicbrainz+lastfm",
            fetchedAtEpochSec = 2_000L,
            expiresAtEpochSec = 5_000L
        )
        repository.upsert(updated)

        val result = repository.findValidByArtistIds(listOf("artist-1"), nowEpochSec = 2_500L)
        assertEquals(mapOf("artist-1" to updated), result)
    }

    @Test
    fun `batch lookup returns only valid entries and handles empty or duplicate inputs`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("genres.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        val validEntry = CachedArtistGenres("a1", listOf("jazz"), "musicbrainz", 1_000L, 5_000L)
        val negativeEntry = CachedArtistGenres("a2", emptyList(), "none", 1_000L, 4_000L)
        val expiredEntry = CachedArtistGenres("a3", listOf("punk"), "musicbrainz", 1_000L, 2_000L)

        repository.upsert(validEntry)
        repository.upsert(negativeEntry)
        repository.upsert(expiredEntry)

        assertTrue(repository.findValidByArtistIds(emptyList(), nowEpochSec = 3_000L).isEmpty())

        val result = repository.findValidByArtistIds(
            listOf("a1", "a2", "a3", "missing", "a1"),
            nowEpochSec = 3_000L
        )

        assertEquals(
            mapOf(
                "a1" to validEntry,
                "a2" to negativeEntry
            ),
            result
        )
    }

    @Test
    fun `batch lookup chunks large artist id collections safely`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("large-batch.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        val total = 650
        for (i in 1..total) {
            repository.upsert(
                CachedArtistGenres(
                    spotifyArtistId = "artist-$i",
                    genres = listOf("genre-$i"),
                    source = "musicbrainz",
                    fetchedAtEpochSec = 100L,
                    expiresAtEpochSec = if (i % 2 == 0) 5_000L else 500L
                )
            )
        }

        val allIds = (1..total).map { "artist-$it" }
        val result = repository.findValidByArtistIds(allIds, nowEpochSec = 1_000L)

        assertEquals(total / 2, result.size)
        assertEquals(listOf("genre-2"), result["artist-2"]?.genres)
        assertEquals(listOf("genre-650"), result["artist-650"]?.genres)
        assertFalse(result.containsKey("artist-1"))
    }

    @Test
    fun `reopening repository on same sqlite file preserves data and WAL mode`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("nested/dir/statify-genres.db")
        val firstRepo = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        assertTrue(Files.exists(dbPath))

        val entry = CachedArtistGenres(
            spotifyArtistId = "artist-persist",
            genres = listOf("post-rock", "math rock"),
            source = "musicbrainz",
            fetchedAtEpochSec = 10_000L,
            expiresAtEpochSec = 20_000L
        )
        firstRepo.upsert(entry)

        DriverManager.getConnection("jdbc:sqlite:$dbPath").use { conn ->
            conn.createStatement().use { stmt ->
                stmt.executeQuery("PRAGMA journal_mode;").use { rs ->
                    assertTrue(rs.next())
                    assertEquals("wal", rs.getString(1).lowercase())
                }
            }
        }

        val reopenedRepo = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)
        val result = reopenedRepo.findValidByArtistIds(listOf("artist-persist"), nowEpochSec = 15_000L)

        assertEquals(mapOf("artist-persist" to entry), result)
    }

    @Test
    fun `handles concurrent upserts without lock contention`(@TempDir tempDir: Path) {
        val dbPath = tempDir.resolve("concurrent.db")
        val repository = SqliteArtistGenreCacheRepository(dbPath.toString(), objectMapper)

        val threadCount = 8
        val writesPerThread = 25
        val executor = Executors.newFixedThreadPool(threadCount)
        try {
            val tasks = (0 until threadCount).map { threadIdx ->
                Callable {
                    for (i in 0 until writesPerThread) {
                        val id = "artist-$threadIdx-$i"
                        repository.upsert(
                            CachedArtistGenres(
                                spotifyArtistId = id,
                                genres = listOf("genre-$threadIdx"),
                                source = "musicbrainz",
                                fetchedAtEpochSec = 100L,
                                expiresAtEpochSec = 10_000L
                            )
                        )
                    }
                }
            }
            executor.invokeAll(tasks).forEach { it.get() }
        } finally {
            executor.shutdownNow()
        }

        val expectedIds = (0 until threadCount).flatMap { t -> (0 until writesPerThread).map { i -> "artist-$t-$i" } }
        val result = repository.findValidByArtistIds(expectedIds, nowEpochSec = 500L)

        assertEquals(threadCount * writesPerThread, result.size)
    }

    @Test
    fun `supports in-memory sqlite path without creating files`() {
        val repository = SqliteArtistGenreCacheRepository(":memory:", objectMapper)
        try {
            val entry = CachedArtistGenres(
                spotifyArtistId = "mem-artist",
                genres = listOf("synthpop"),
                source = "musicbrainz",
                fetchedAtEpochSec = 100L,
                expiresAtEpochSec = 1_000L
            )
            repository.upsert(entry)

            val result = repository.findValidByArtistIds(listOf("mem-artist"), nowEpochSec = 500L)
            assertEquals(mapOf("mem-artist" to entry), result)
        } finally {
            repository.close()
        }
    }
}
