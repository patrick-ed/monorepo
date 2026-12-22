package com.patrickdd.statify.controller

import com.patrickdd.statify.genre.ArtistLookupRequest
import com.patrickdd.statify.genre.GenreAggregator
import org.springframework.beans.factory.annotation.Value
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/artist-genres")
class ArtistGenreController(
    private val genreAggregator: GenreAggregator,
    @Value("\${statify.genres.max-batch-size:25}")
    private val maxBatchSize: Int = DEFAULT_MAX_BATCH_SIZE
) {

    @PostMapping
    fun getArtistGenres(@RequestBody requests: List<ArtistLookupRequest>): ResponseEntity<Any> {
        if (requests.isEmpty()) {
            return badRequest("Request body must contain at least one artist")
        }
        if (requests.size > maxBatchSize) {
            return badRequest("Batch size ${requests.size} exceeds maximum allowed size of $maxBatchSize")
        }

        for ((index, request) in requests.withIndex()) {
            if (request.id.isBlank()) {
                return badRequest("Artist at index $index must have a non-blank id")
            }
            if (request.id.length > MAX_ID_LENGTH) {
                return badRequest("Artist id at index $index exceeds maximum length of $MAX_ID_LENGTH")
            }
            if (request.name.isBlank()) {
                return badRequest("Artist at index $index must have a non-blank name")
            }
            if (request.name.length > MAX_NAME_LENGTH) {
                return badRequest("Artist name at index $index exceeds maximum length of $MAX_NAME_LENGTH")
            }
        }

        return ResponseEntity.ok(genreAggregator.lookupGenres(requests))
    }

    private fun badRequest(message: String): ResponseEntity<Any> {
        return ResponseEntity.badRequest().body(mapOf("error" to message))
    }

    companion object {
        const val DEFAULT_MAX_BATCH_SIZE = 25
        const val MAX_ID_LENGTH = 64
        const val MAX_NAME_LENGTH = 256
    }
}
