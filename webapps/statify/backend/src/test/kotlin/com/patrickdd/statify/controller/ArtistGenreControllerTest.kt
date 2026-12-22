package com.patrickdd.statify.controller

import com.fasterxml.jackson.databind.ObjectMapper
import com.patrickdd.statify.config.FilterConfig
import com.patrickdd.statify.filter.RateLimitFilter
import com.patrickdd.statify.genre.ArtistLookupRequest
import com.patrickdd.statify.genre.GenreAggregator
import org.junit.jupiter.api.Test
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.`when`
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest
import org.springframework.context.annotation.ComponentScan
import org.springframework.context.annotation.FilterType
import org.springframework.http.MediaType
import org.springframework.test.context.bean.override.mockito.MockitoBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.content
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status

@WebMvcTest(
    controllers = [ArtistGenreController::class],
    excludeFilters = [
        ComponentScan.Filter(
            type = FilterType.ASSIGNABLE_TYPE,
            classes = [RateLimitFilter::class, FilterConfig::class]
        )
    ]
)
class ArtistGenreControllerTest {

    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var objectMapper: ObjectMapper

    @MockitoBean
    private lateinit var genreAggregator: GenreAggregator

    @Test
    fun `valid POST returns 200 with artist genre map`() {
        val requests = listOf(ArtistLookupRequest(id = "id1", name = "My Bloody Valentine"))
        `when`(genreAggregator.lookupGenres(requests)).thenReturn(
            mapOf("id1" to listOf("shoegaze", "dream pop"))
        )

        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(requests))
        )
            .andExpect(status().isOk)
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
            .andExpect(content().json("""{"id1": ["shoegaze", "dream pop"]}""", true))

        verify(genreAggregator).lookupGenres(requests)
    }

    @Test
    fun `valid POST at max batch size and field length boundaries returns 200`() {
        val maxId = "a".repeat(64)
        val maxName = "N".repeat(256)
        val requests = (1..25).map { idx ->
            if (idx == 1) {
                ArtistLookupRequest(id = maxId, name = maxName)
            } else {
                ArtistLookupRequest(id = "id$idx", name = "Artist $idx")
            }
        }
        val expected = requests.associate { it.id to listOf("indie rock") }
        `when`(genreAggregator.lookupGenres(requests)).thenReturn(expected)

        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(requests))
        )
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.$maxId[0]").value("indie rock"))
    }

    @Test
    fun `empty body array returns 400`() {
        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content("[]")
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `oversized batch exceeding 25 returns 400`() {
        val requests = (1..26).map { ArtistLookupRequest(id = "id$it", name = "Artist $it") }

        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(requests))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `blank id returns 400`() {
        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""[{"id": "   ", "name": "Slowdive"}]""")
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `missing id returns 400`() {
        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""[{"name": "Slowdive"}]""")
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `blank name returns 400`() {
        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""[{"id": "id1", "name": "  "}]""")
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `missing name returns 400`() {
        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""[{"id": "id1"}]""")
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `overlong id exceeding 64 chars returns 400`() {
        val requests = listOf(ArtistLookupRequest(id = "a".repeat(65), name = "Slowdive"))

        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(requests))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }

    @Test
    fun `overlong name exceeding 256 chars returns 400`() {
        val requests = listOf(ArtistLookupRequest(id = "id1", name = "N".repeat(257)))

        mockMvc.perform(
            post("/api/v1/artist-genres")
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(requests))
        )
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.error").isString)

        verifyNoInteractions(genreAggregator)
    }
}
