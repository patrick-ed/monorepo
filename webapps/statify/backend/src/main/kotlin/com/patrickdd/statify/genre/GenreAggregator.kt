package com.patrickdd.statify.genre

import com.patrickdd.statify.genre.cache.ArtistGenreCacheRepository
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import java.time.Clock
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionException
import java.util.concurrent.ConcurrentHashMap

@Service
class GenreAggregator(
    private val cacheRepository: ArtistGenreCacheRepository,
    private val sources: List<BaseGenreSource>,
    private val hitTtlDays: Long = DEFAULT_HIT_TTL_DAYS,
    private val emptyTtlDays: Long = DEFAULT_EMPTY_TTL_DAYS,
    private val maxGenresPerArtist: Int = DEFAULT_MAX_GENRES_PER_ARTIST,
    private val minGenresForShortCircuit: Int = DEFAULT_MIN_GENRES_FOR_SHORT_CIRCUIT,
    private val clock: Clock = Clock.systemUTC()
) {

    @Autowired
    constructor(
        cacheRepository: ArtistGenreCacheRepository,
        sources: List<BaseGenreSource>,
        @Value("\${statify.cache.hit-ttl-days:30}")
        hitTtlDays: Long,
        @Value("\${statify.cache.empty-ttl-days:3}")
        emptyTtlDays: Long,
        @Value("\${statify.genres.max-genres-per-artist:5}")
        maxGenresPerArtist: Int,
        @Value("\${statify.genres.min-genres-for-short-circuit:2}")
        minGenresForShortCircuit: Int
    ) : this(
        cacheRepository = cacheRepository,
        sources = sources,
        hitTtlDays = hitTtlDays,
        emptyTtlDays = emptyTtlDays,
        maxGenresPerArtist = maxGenresPerArtist,
        minGenresForShortCircuit = minGenresForShortCircuit,
        clock = Clock.systemUTC()
    )

    private val logger = LoggerFactory.getLogger(GenreAggregator::class.java)
    private val inFlight = ConcurrentHashMap<String, CompletableFuture<List<String>>>()

    fun lookupGenres(requests: List<ArtistLookupRequest>): Map<String, List<String>> {
        if (requests.isEmpty()) {
            return emptyMap()
        }

        val uniqueById = deduplicateRequests(requests)
        if (uniqueById.isEmpty()) {
            return emptyMap()
        }

        val nowEpochSec = clock.instant().epochSecond
        val cachedById = cacheRepository.findValidByArtistIds(uniqueById.keys, nowEpochSec)

        val resolvedById = LinkedHashMap<String, List<String>>(uniqueById.size)
        for ((artistId, artistRequest) in uniqueById) {
            val cached = cachedById[artistId]
            resolvedById[artistId] = if (cached != null) {
                cached.genres
            } else {
                resolveWithCoalescing(artistRequest)
            }
        }
        return resolvedById
    }

    private fun deduplicateRequests(requests: List<ArtistLookupRequest>): LinkedHashMap<String, ArtistLookupRequest> {
        val uniqueById = LinkedHashMap<String, ArtistLookupRequest>(requests.size)
        for (request in requests) {
            val trimmedId = request.id.trim()
            if (trimmedId.isEmpty()) {
                continue
            }
            val trimmedName = request.name.trim()
            val existing = uniqueById[trimmedId]
            if (existing == null) {
                uniqueById[trimmedId] = ArtistLookupRequest(id = trimmedId, name = trimmedName)
            } else if (existing.name.isBlank() && trimmedName.isNotBlank()) {
                uniqueById[trimmedId] = ArtistLookupRequest(id = trimmedId, name = trimmedName)
            }
        }
        return uniqueById
    }

    private fun resolveWithCoalescing(artist: ArtistLookupRequest): List<String> {
        val newFuture = CompletableFuture<List<String>>()
        val existingFuture = inFlight.putIfAbsent(artist.id, newFuture)
        if (existingFuture != null) {
            return try {
                existingFuture.join()
            } catch (ex: CompletionException) {
                logger.warn(
                    "Coalesced genre lookup failed for artist '{}' ({}): {}",
                    artist.name,
                    artist.id,
                    ex.cause?.message ?: ex.message
                )
                emptyList()
            }
        }

        return try {
            val genres = resolveFromSourcesAndCache(artist)
            newFuture.complete(genres)
            genres
        } catch (ex: Throwable) {
            newFuture.completeExceptionally(ex)
            throw ex
        } finally {
            inFlight.remove(artist.id, newFuture)
        }
    }

    private fun resolveFromSourcesAndCache(artist: ArtistLookupRequest): List<String> {
        val enabledSources = sources
            .filter { it.isEnabled() }
            .sortedBy { it.priority }

        val accumulated = LinkedHashSet<String>()
        val usedSources = LinkedHashSet<String>()
        var anySucceeded = false

        for (source in enabledSources) {
            val result = try {
                source.fetchGenres(artist)
            } catch (ex: Exception) {
                logger.warn(
                    "Unexpected exception from genre source '{}' for artist '{}' ({}): {}",
                    source.sourceName,
                    artist.name,
                    artist.id,
                    ex.message,
                    ex
                )
                GenreFetchResult(emptyList(), source.sourceName, succeeded = false)
            }

            if (!result.succeeded) {
                continue
            }

            anySucceeded = true
            var contributed = false
            for (genre in result.genres) {
                if (accumulated.size >= maxGenresPerArtist) {
                    break
                }
                if (genre.isNotBlank() && accumulated.add(genre)) {
                    contributed = true
                }
            }

            if (contributed) {
                usedSources.add(result.source.ifBlank { source.sourceName })
            }

            if (accumulated.size >= minGenresForShortCircuit || accumulated.size >= maxGenresPerArtist) {
                break
            }
        }

        val resolvedGenres = accumulated.toList()
        val nowEpochSec = clock.instant().epochSecond

        if (resolvedGenres.isNotEmpty()) {
            val entry = CachedArtistGenres(
                spotifyArtistId = artist.id,
                genres = resolvedGenres,
                source = usedSources.joinToString("+"),
                fetchedAtEpochSec = nowEpochSec,
                expiresAtEpochSec = nowEpochSec + hitTtlDays * SECONDS_PER_DAY
            )
            safeCacheUpsert(entry)
        } else if (anySucceeded) {
            val entry = CachedArtistGenres(
                spotifyArtistId = artist.id,
                genres = emptyList(),
                source = usedSources.ifEmpty { listOf("none") }.joinToString("+"),
                fetchedAtEpochSec = nowEpochSec,
                expiresAtEpochSec = nowEpochSec + emptyTtlDays * SECONDS_PER_DAY
            )
            safeCacheUpsert(entry)
        }

        return resolvedGenres
    }

    private fun safeCacheUpsert(entry: CachedArtistGenres) {
        try {
            cacheRepository.upsert(entry)
        } catch (ex: Exception) {
            logger.warn(
                "Failed to persist genre cache entry for artist '{}': {}",
                entry.spotifyArtistId,
                ex.message,
                ex
            )
        }
    }

    companion object {
        private const val SECONDS_PER_DAY = 86_400L
        const val DEFAULT_HIT_TTL_DAYS = 30L
        const val DEFAULT_EMPTY_TTL_DAYS = 3L
        const val DEFAULT_MAX_GENRES_PER_ARTIST = 5
        const val DEFAULT_MIN_GENRES_FOR_SHORT_CIRCUIT = 2
    }
}
