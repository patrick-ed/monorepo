package com.patrickdd.statify.genre.source

import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.patrickdd.statify.genre.ArtistLookupRequest
import com.patrickdd.statify.genre.BaseGenreSource
import com.patrickdd.statify.genre.GenreNormalizer
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.client.SimpleClientHttpRequestFactory
import org.springframework.stereotype.Component
import org.springframework.web.client.HttpClientErrorException
import org.springframework.web.client.RestClient
import org.springframework.web.util.UriComponentsBuilder
import java.net.URI
import java.time.Duration

@Component
open class MusicBrainzGenreSource(
    normalizer: GenreNormalizer,
    restClient: RestClient,
    baseUrl: String = DEFAULT_BASE_URL,
    userAgent: String = DEFAULT_USER_AGENT,
    private val enabled: Boolean = true,
    requestsPerSecond: Long = DEFAULT_REQUESTS_PER_SECOND,
    maxGenresPerArtist: Int = DEFAULT_MAX_GENRES_PER_ARTIST
) : BaseGenreSource(normalizer, requestsPerSecond, maxGenresPerArtist) {

    @Autowired
    constructor(
        normalizer: GenreNormalizer,
        @Value("\${statify.genres.musicbrainz.enabled:true}")
        enabled: Boolean,
        @Value("\${statify.genres.musicbrainz.base-url:https://musicbrainz.org/ws/2}")
        baseUrl: String,
        @Value("\${statify.genres.musicbrainz.user-agent:Statify/1.0 (https://github.com/patrick-ed/monorepo)}")
        userAgent: String,
        @Value("\${statify.genres.musicbrainz.requests-per-second:1}")
        requestsPerSecond: Long,
        @Value("\${statify.genres.musicbrainz.connect-timeout-ms:5000}")
        connectTimeoutMs: Int,
        @Value("\${statify.genres.musicbrainz.read-timeout-ms:10000}")
        readTimeoutMs: Int,
        @Value("\${statify.genres.max-genres-per-artist:5}")
        maxGenresPerArtist: Int
    ) : this(
        normalizer = normalizer,
        restClient = createRestClient(
            userAgent = userAgent,
            connectTimeoutMs = connectTimeoutMs,
            readTimeoutMs = readTimeoutMs
        ),
        baseUrl = baseUrl,
        userAgent = userAgent,
        enabled = enabled,
        requestsPerSecond = requestsPerSecond,
        maxGenresPerArtist = maxGenresPerArtist
    )

    private val normalizedBaseUrl: String = baseUrl.trimEnd('/')
    private val restClient: RestClient = restClient.mutate()
        .defaultHeader(HttpHeaders.USER_AGENT, userAgent)
        .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
        .build()

    override val sourceName: String = SOURCE_NAME
    override val priority: Int = PRIORITY

    override fun isEnabled(): Boolean = enabled

    override fun fetchRawTags(artist: ArtistLookupRequest): List<String> {
        val mbidFromUrl = if (artist.id.isNotBlank()) {
            lookupMbidBySpotifyUrl(artist.id)
        } else {
            null
        }

        if (mbidFromUrl != null) {
            return fetchArtistGenresByMbid(mbidFromUrl)
        }

        if (artist.name.isBlank()) {
            return emptyList()
        }

        val mbidFromSearch = searchMbidByArtistName(artist.name) ?: return emptyList()
        return fetchArtistGenresByMbid(mbidFromSearch)
    }

    private fun lookupMbidBySpotifyUrl(spotifyArtistId: String): String? {
        val uri = buildUrlLookupUri(spotifyArtistId)
        acquireRateLimitToken()
        return try {
            val response = restClient.get()
                .uri(uri)
                .retrieve()
                .body(MusicBrainzUrlResponse::class.java)

            response?.relations
                .orEmpty()
                .mapNotNull { it.artist?.id?.trim()?.takeIf(String::isNotEmpty) }
                .firstOrNull()
        } catch (ex: HttpClientErrorException) {
            if (ex.statusCode == HttpStatus.NOT_FOUND) {
                null
            } else {
                throw ex
            }
        }
    }

    private fun searchMbidByArtistName(artistName: String): String? {
        val uri = buildArtistSearchUri(artistName)
        acquireRateLimitToken()
        val response = restClient.get()
            .uri(uri)
            .retrieve()
            .body(MusicBrainzArtistSearchResponse::class.java)

        val candidates = response?.artists
            .orEmpty()
            .filter { !it.id.isNullOrBlank() }

        return selectBestMatchMbid(artistName, candidates)
    }

    private fun fetchArtistGenresByMbid(mbid: String): List<String> {
        val uri = buildArtistLookupUri(mbid)
        acquireRateLimitToken()
        return try {
            val response = restClient.get()
                .uri(uri)
                .retrieve()
                .body(MusicBrainzArtistDetailResponse::class.java)
                ?: return emptyList()

            val officialGenres = extractSortedTagNames(response.genres)
            if (officialGenres.isNotEmpty()) {
                officialGenres
            } else {
                extractSortedTagNames(response.tags)
            }
        } catch (ex: HttpClientErrorException) {
            if (ex.statusCode == HttpStatus.NOT_FOUND) {
                emptyList()
            } else {
                throw ex
            }
        }
    }

    internal fun buildUrlLookupUri(spotifyArtistId: String): URI {
        val spotifyUrl = "$SPOTIFY_ARTIST_URL_PREFIX${spotifyArtistId.trim()}"
        return UriComponentsBuilder.fromUriString(normalizedBaseUrl)
            .path("/url")
            .queryParam("resource", "{resource}")
            .queryParam("inc", "artist-rels")
            .queryParam("fmt", "json")
            .encode()
            .buildAndExpand(mapOf("resource" to spotifyUrl))
            .toUri()
    }

    internal fun buildArtistLookupUri(mbid: String): URI {
        val basePath = UriComponentsBuilder.fromUriString(normalizedBaseUrl)
            .pathSegment("artist", "{mbid}")
            .encode()
            .buildAndExpand(mapOf("mbid" to mbid.trim()))
            .toUriString()
        return UriComponentsBuilder.fromUriString(basePath)
            .queryParam("inc", "genres+tags")
            .queryParam("fmt", "json")
            .build(true)
            .toUri()
    }

    internal fun buildArtistSearchUri(artistName: String): URI {
        val luceneQuery = "artist:\"${escapeLucenePhrase(artistName)}\""
        return UriComponentsBuilder.fromUriString(normalizedBaseUrl)
            .path("/artist")
            .queryParam("query", "{query}")
            .queryParam("limit", SEARCH_LIMIT)
            .queryParam("fmt", "json")
            .encode()
            .buildAndExpand(mapOf("query" to luceneQuery))
            .toUri()
    }

    companion object {
        const val SOURCE_NAME = "musicbrainz"
        const val PRIORITY = 10
        const val DEFAULT_BASE_URL = "https://musicbrainz.org/ws/2"
        const val DEFAULT_USER_AGENT = "Statify/1.0 (https://github.com/patrick-ed/monorepo)"
        const val DEFAULT_REQUESTS_PER_SECOND = 1L
        const val DEFAULT_CONNECT_TIMEOUT_MS = 5000
        const val DEFAULT_READ_TIMEOUT_MS = 10000
        const val DEFAULT_MAX_GENRES_PER_ARTIST = 5

        private const val SPOTIFY_ARTIST_URL_PREFIX = "https://open.spotify.com/artist/"
        private const val SEARCH_LIMIT = 5
        private const val EXACT_MATCH_MIN_SCORE = 80
        private const val FALLBACK_TOP_MATCH_MIN_SCORE = 95

        fun createRestClient(
            userAgent: String = DEFAULT_USER_AGENT,
            connectTimeoutMs: Int = DEFAULT_CONNECT_TIMEOUT_MS,
            readTimeoutMs: Int = DEFAULT_READ_TIMEOUT_MS,
            builder: RestClient.Builder = RestClient.builder()
        ): RestClient {
            val requestFactory = SimpleClientHttpRequestFactory().apply {
                setConnectTimeout(Duration.ofMillis(connectTimeoutMs.toLong()))
                setReadTimeout(Duration.ofMillis(readTimeoutMs.toLong()))
            }
            return builder
                .requestFactory(requestFactory)
                .defaultHeader(HttpHeaders.USER_AGENT, userAgent)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build()
        }

        internal fun escapeLucenePhrase(input: String): String =
            input.trim()
                .replace("\\", "\\\\")
                .replace("\"", "\\\"")

        internal fun selectBestMatchMbid(
            artistName: String,
            candidates: List<MusicBrainzArtistSearchCandidate>
        ): String? {
            if (candidates.isEmpty()) return null
            val targetName = artistName.trim()

            val exactMatch = candidates
                .filter {
                    it.score >= EXACT_MATCH_MIN_SCORE &&
                        it.name?.trim()?.equals(targetName, ignoreCase = true) == true
                }
                .maxByOrNull { it.score }

            if (exactMatch != null) {
                return exactMatch.id?.trim()?.takeIf(String::isNotEmpty)
            }

            val topResult = candidates.maxByOrNull { it.score }
            return topResult
                ?.takeIf { it.score >= FALLBACK_TOP_MATCH_MIN_SCORE }
                ?.id
                ?.trim()
                ?.takeIf(String::isNotEmpty)
        }

        internal fun extractSortedTagNames(tags: List<MusicBrainzTag>?): List<String> =
            tags.orEmpty()
                .filter { it.count > 0 && !it.name.isNullOrBlank() }
                .sortedByDescending { it.count }
                .map { it.name!! }
    }
}

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzUrlResponse(
    val relations: List<MusicBrainzRelation>? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzRelation(
    val artist: MusicBrainzArtistRef? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzArtistRef(
    val id: String? = null,
    val name: String? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzArtistDetailResponse(
    val id: String? = null,
    val name: String? = null,
    val genres: List<MusicBrainzTag>? = null,
    val tags: List<MusicBrainzTag>? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzTag(
    val name: String? = null,
    val count: Int = 0
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzArtistSearchResponse(
    val artists: List<MusicBrainzArtistSearchCandidate>? = null
)

@JsonIgnoreProperties(ignoreUnknown = true)
internal data class MusicBrainzArtistSearchCandidate(
    val id: String? = null,
    val name: String? = null,
    val score: Int = 0
)
