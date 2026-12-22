package com.patrickdd.statify.genre.source

import com.patrickdd.statify.genre.ArtistLookupRequest
import com.patrickdd.statify.genre.GenreNormalizer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.test.web.client.MockRestServiceServer
import org.springframework.test.web.client.match.MockRestRequestMatchers.header
import org.springframework.test.web.client.match.MockRestRequestMatchers.method
import org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo
import org.springframework.test.web.client.response.MockRestResponseCreators.withStatus
import org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess
import org.springframework.web.client.RestClient
import java.net.URI
import java.util.concurrent.atomic.AtomicInteger

class MusicBrainzGenreSourceTest {

    private val baseUrl = "https://musicbrainz.org/ws/2"
    private val userAgent = "Statify-Test/1.0 (https://github.com/patrick-ed/monorepo)"
    private val normalizer = GenreNormalizer()

    private class CountingMusicBrainzGenreSource(
        normalizer: GenreNormalizer,
        restClient: RestClient,
        baseUrl: String,
        userAgent: String,
        enabled: Boolean = true,
        requestsPerSecond: Long = 1000L,
        maxGenresPerArtist: Int = 5
    ) : MusicBrainzGenreSource(
        normalizer = normalizer,
        restClient = restClient,
        baseUrl = baseUrl,
        userAgent = userAgent,
        enabled = enabled,
        requestsPerSecond = requestsPerSecond,
        maxGenresPerArtist = maxGenresPerArtist
    ) {
        val rateLimitAcquisitions = AtomicInteger(0)

        override fun acquireRateLimitToken() {
            rateLimitAcquisitions.incrementAndGet()
        }
    }

    private fun createFixture(
        enabled: Boolean = true,
        maxGenresPerArtist: Int = 5
    ): Pair<CountingMusicBrainzGenreSource, MockRestServiceServer> {
        val builder = RestClient.builder()
        val server = MockRestServiceServer.bindTo(builder).build()
        val source = CountingMusicBrainzGenreSource(
            normalizer = normalizer,
            restClient = builder.build(),
            baseUrl = baseUrl,
            userAgent = userAgent,
            enabled = enabled,
            requestsPerSecond = 1000L,
            maxGenresPerArtist = maxGenresPerArtist
        )
        return source to server
    }

    @Test
    fun `metadata exposes expected source name and priority`() {
        val (source, _) = createFixture()
        assertEquals("musicbrainz", source.sourceName)
        assertEquals(10, source.priority)
        assertTrue(source.isEnabled())
    }

    @Test
    fun `strategy 1 happy path looks up spotify url relation then fetches official genres sorted normalized and capped`() {
        val (source, server) = createFixture(maxGenresPerArtist = 3)
        val spotifyId = "4Z8W4fKeB5YxbusRsdQVPb"
        val mbid = "a74b1b7f-71a5-4011-9441-d0b5e4122711"

        val expectedUrlUri = source.buildUrlLookupUri(spotifyId)
        val expectedArtistUri = source.buildArtistLookupUri(mbid)

        assertEquals(
            "$baseUrl/artist/$mbid?inc=genres+tags&fmt=json",
            expectedArtistUri.toASCIIString()
        )

        server.expect(requestTo(expectedUrlUri))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andExpect(header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE))
            .andRespond(
                withSuccess(
                    """
                    {
                      "id": "url-1",
                      "resource": "https://open.spotify.com/artist/$spotifyId",
                      "relations": [
                        {
                          "type": "streaming",
                          "artist": {
                            "id": "$mbid",
                            "name": "Radiohead"
                          }
                        }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        server.expect(requestTo(expectedArtistUri))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andExpect(header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE))
            .andRespond(
                withSuccess(
                    """
                    {
                      "id": "$mbid",
                      "name": "Radiohead",
                      "genres": [
                        { "name": "Electronic", "count": 12 },
                        { "name": "Alternative-Rock", "count": 42 },
                        { "name": "seen live", "count": 99 },
                        { "name": "Zero Count Genre", "count": 0 },
                        { "name": "Negative Count Genre", "count": -1 },
                        { "name": "Art_Rock", "count": 25 },
                        { "name": "alternative rock", "count": 10 },
                        { "name": "Experimental Rock", "count": 8 }
                      ],
                      "tags": [
                        { "name": "british", "count": 500 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Radiohead"))

        server.verify()
        assertTrue(result.succeeded)
        assertEquals("musicbrainz", result.source)
        // Sorted by count desc, filtered (count > 0, noise removed), normalized, deduplicated, capped at 3
        assertEquals(listOf("alternative rock", "art rock", "electronic"), result.genres)
        assertEquals(2, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `artist lookup falls back to tags when official genres are empty or zero-count`() {
        val (source, server) = createFixture()
        val spotifyId = "12345"
        val mbid = "mbid-tags-only"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """{"relations":[{"artist":{"id":"$mbid"}}]}""",
                    MediaType.APPLICATION_JSON
                )
            )

        server.expect(requestTo(source.buildArtistLookupUri(mbid)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """
                    {
                      "id": "$mbid",
                      "genres": [
                        { "name": "unvoted", "count": 0 }
                      ],
                      "tags": [
                        { "name": "Dream-Pop", "count": 4 },
                        { "name": "Shoegaze", "count": 15 },
                        { "name": "ignored", "count": 0 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Slowdive"))

        server.verify()
        assertTrue(result.succeeded)
        assertEquals(listOf("shoegaze", "dream pop"), result.genres)
        assertEquals(2, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `strategy 1 404 falls back to strategy 2 name search and artist lookup`() {
        val (source, server) = createFixture()
        val spotifyId = "missing-url-id"
        val mbid = "matched-mbid-1"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.NOT_FOUND))

        server.expect(requestTo(source.buildArtistSearchUri("My Bloody Valentine")))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andExpect(header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE))
            .andRespond(
                withSuccess(
                    """
                    {
                      "artists": [
                        { "id": "tribute-mbid", "name": "My Bloody Valentine Tribute", "score": 100 },
                        { "id": "$mbid", "name": "my bloody valentine", "score": 85 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        server.expect(requestTo(source.buildArtistLookupUri(mbid)))
            .andExpect(method(HttpMethod.GET))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """
                    {
                      "id": "$mbid",
                      "genres": [
                        { "name": "shoegaze", "count": 50 },
                        { "name": "noise pop", "count": 20 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "My Bloody Valentine"))

        server.verify()
        assertTrue(result.succeeded)
        assertEquals(listOf("shoegaze", "noise pop"), result.genres)
        // 3 outbound requests: URL lookup (404), artist search (200), artist detail (200)
        assertEquals(3, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `strategy 2 accepts top result with score 95 or higher when exact match is absent`() {
        val (source, server) = createFixture()
        val spotifyId = "sigur-ros-id"
        val mbid = "sigur-ros-mbid"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.NOT_FOUND))

        server.expect(requestTo(source.buildArtistSearchUri("Sigur Ros")))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """
                    {
                      "artists": [
                        { "id": "$mbid", "name": "Sigur Rós", "score": 96 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        server.expect(requestTo(source.buildArtistLookupUri(mbid)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """
                    {
                      "id": "$mbid",
                      "genres": [
                        { "name": "post-rock", "count": 40 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Sigur Ros"))

        server.verify()
        assertTrue(result.succeeded)
        assertEquals(listOf("post rock"), result.genres)
    }

    @Test
    fun `special characters in artist names are properly lucene-escaped and uri-encoded`() {
        val (source, server) = createFixture()
        val specialArtists = listOf(
            Triple("acdc-id", "AC/DC", "mbid-acdc") to "hard rock",
            Triple("sg-id", "Simon & Garfunkel", "mbid-sg") to "folk rock",
            Triple("al-id", """Weird "Al" Yankovic""", "mbid-al") to "comedy rock",
            Triple("brace-id", """Artist \ {Test} 100%""", "mbid-brace") to "indie rock"
        )

        // Verify URI encoding safety directly
        val sgUri: URI = source.buildArtistSearchUri("Simon & Garfunkel")
        assertTrue(sgUri.rawQuery.contains("%26"), "Ampersand must be percent-encoded in query param: ${sgUri.rawQuery}")
        assertFalse(sgUri.rawQuery.contains("Garfunkel="), "Ampersand must not split query parameters")

        val alUri: URI = source.buildArtistSearchUri("""Weird "Al" Yankovic""")
        assertEquals("""Weird \"Al\" Yankovic""", MusicBrainzGenreSource.escapeLucenePhrase("""Weird "Al" Yankovic"""))
        assertTrue(alUri.rawQuery.contains("%5C%22"), "Escaped quotes must be percent-encoded: ${alUri.rawQuery}")

        val backslashUri: URI = source.buildArtistSearchUri("""Artist \ {Test} 100%""")
        assertEquals("""Artist \\ {Test} 100%""", MusicBrainzGenreSource.escapeLucenePhrase("""Artist \ {Test} 100%"""))
        assertTrue(backslashUri.rawQuery.contains("%5C%5C"), "Escaped backslash must be percent-encoded: ${backslashUri.rawQuery}")
        assertTrue(backslashUri.rawQuery.contains("100%25"), "Percent sign must be percent-encoded: ${backslashUri.rawQuery}")

        for ((artistInfo, expectedGenre) in specialArtists) {
            val (spotifyId, artistName, mbid) = artistInfo

            server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
                .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
                .andRespond(withStatus(HttpStatus.NOT_FOUND))

            server.expect(requestTo(source.buildArtistSearchUri(artistName)))
                .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
                .andRespond(
                    withSuccess(
                        """{"artists":[{"id":"$mbid","name":${jsonString(artistName)},"score":100}]}""",
                        MediaType.APPLICATION_JSON
                    )
                )

            server.expect(requestTo(source.buildArtistLookupUri(mbid)))
                .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
                .andRespond(
                    withSuccess(
                        """{"id":"$mbid","genres":[{"name":"$expectedGenre","count":10}]}""",
                        MediaType.APPLICATION_JSON
                    )
                )

            val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = artistName))
            server.verify()
            server.reset()
            assertTrue(result.succeeded, "Expected success for $artistName")
            assertEquals(listOf(expectedGenre), result.genres, "Unexpected genres for $artistName")
        }
    }

    @Test
    fun `clean miss returns succeeded true with empty genres when url is 404 and search has no matches`() {
        val (source, server) = createFixture()
        val spotifyId = "unknown-artist-id"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.NOT_FOUND))

        server.expect(requestTo(source.buildArtistSearchUri("Unknown Local Band")))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """{"artists":[]}""",
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Unknown Local Band"))

        server.verify()
        assertTrue(result.succeeded)
        assertEquals("musicbrainz", result.source)
        assertTrue(result.genres.isEmpty())
        assertEquals(2, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `low confidence search results are treated as clean miss`() {
        val (source, server) = createFixture()
        val spotifyId = "ambiguous-id"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.NOT_FOUND))

        server.expect(requestTo(source.buildArtistSearchUri("Echo")))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(
                withSuccess(
                    """
                    {
                      "artists": [
                        { "id": "other-1", "name": "Echo & The Bunnymen", "score": 90 },
                        { "id": "other-2", "name": "Echo", "score": 75 }
                      ]
                    }
                    """.trimIndent(),
                    MediaType.APPLICATION_JSON
                )
            )

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Echo"))

        server.verify()
        assertTrue(result.succeeded)
        assertTrue(result.genres.isEmpty())
        assertEquals(2, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `upstream 503 error is isolated by BaseGenreSource and returns succeeded false`() {
        val (source, server) = createFixture()
        val spotifyId = "503-artist-id"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE))

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Radiohead"))

        server.verify()
        assertFalse(result.succeeded)
        assertEquals("musicbrainz", result.source)
        assertTrue(result.genres.isEmpty())
    }

    @Test
    fun `upstream 429 rate limit error is isolated by BaseGenreSource and returns succeeded false`() {
        val (source, server) = createFixture()
        val spotifyId = "429-artist-id"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.NOT_FOUND))

        server.expect(requestTo(source.buildArtistSearchUri("Radiohead")))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS))

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Radiohead"))

        server.verify()
        assertFalse(result.succeeded)
        assertEquals("musicbrainz", result.source)
        assertTrue(result.genres.isEmpty())
    }

    @Test
    fun `io timeout is isolated by BaseGenreSource and returns succeeded false`() {
        val (source, server) = createFixture()
        val spotifyId = "timeout-artist-id"

        server.expect(requestTo(source.buildUrlLookupUri(spotifyId)))
            .andExpect(header(HttpHeaders.USER_AGENT, userAgent))
            .andRespond { throw java.net.SocketTimeoutException("Read timed out") }

        val result = source.fetchGenres(ArtistLookupRequest(id = spotifyId, name = "Radiohead"))

        server.verify()
        assertFalse(result.succeeded)
        assertEquals("musicbrainz", result.source)
        assertTrue(result.genres.isEmpty())
    }

    @Test
    fun `disabled source makes no http calls and returns succeeded false`() {
        val (source, server) = createFixture(enabled = false)

        val result = source.fetchGenres(ArtistLookupRequest(id = "abc", name = "Radiohead"))

        server.verify()
        assertFalse(source.isEnabled())
        assertFalse(result.succeeded)
        assertTrue(result.genres.isEmpty())
        assertEquals(0, source.rateLimitAcquisitions.get())
    }

    @Test
    fun `spring context injects MusicBrainzGenreSource via autowired constructor with defaults and overrides`() {
        val runner = org.springframework.boot.test.context.runner.ApplicationContextRunner()
            .withBean(GenreNormalizer::class.java)
            .withBean(MusicBrainzGenreSource::class.java)

        runner.run { ctx ->
            val bean = ctx.getBean(MusicBrainzGenreSource::class.java)
            assertTrue(bean.isEnabled())
            assertEquals("musicbrainz", bean.sourceName)
            assertEquals(10, bean.priority)
        }

        runner.withPropertyValues(
            "statify.genres.musicbrainz.enabled=false",
            "statify.genres.musicbrainz.base-url=https://custom.example/ws/2/",
            "statify.genres.musicbrainz.user-agent=CustomAgent/2.0",
            "statify.genres.musicbrainz.requests-per-second=2",
            "statify.genres.musicbrainz.connect-timeout-ms=1000",
            "statify.genres.musicbrainz.read-timeout-ms=2000",
            "statify.genres.max-genres-per-artist=3"
        ).run { ctx ->
            val bean = ctx.getBean(MusicBrainzGenreSource::class.java)
            assertFalse(bean.isEnabled())
            assertEquals(
                "https://custom.example/ws/2/artist/test-mbid?inc=genres+tags&fmt=json",
                bean.buildArtistLookupUri("test-mbid").toASCIIString()
            )
        }
    }

    private fun jsonString(value: String): String =
        "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
}
