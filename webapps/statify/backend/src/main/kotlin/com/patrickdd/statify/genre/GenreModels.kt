package com.patrickdd.statify.genre

data class ArtistLookupRequest(
    val id: String = "",
    val name: String = ""
)

data class CachedArtistGenres(
    val spotifyArtistId: String,
    val genres: List<String>,
    val source: String,
    val fetchedAtEpochSec: Long,
    val expiresAtEpochSec: Long
)

data class GenreFetchResult(
    val genres: List<String>,
    val source: String,
    val succeeded: Boolean
)
