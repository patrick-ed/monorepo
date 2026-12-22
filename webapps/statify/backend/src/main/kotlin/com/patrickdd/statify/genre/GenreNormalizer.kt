package com.patrickdd.statify.genre

import org.springframework.stereotype.Component
import java.util.Locale

@Component
class GenreNormalizer {

    companion object {
        const val MIN_TAG_LENGTH = 2
        const val MAX_TAG_LENGTH = 50

        private val SEPARATOR_REGEX = Regex("[\\s_\\-\u2013\u2014]+")
        private val URL_OR_HANDLE_REGEX = Regex("(https?://|www\\.|@)", RegexOption.IGNORE_CASE)
        private val NOISE_TAGS = setOf(
            "seen live",
            "favorite",
            "favorites",
            "favourite",
            "favourites",
            "albums i own",
            "my music",
            "check out",
            "to listen",
            "under 2000 listeners",
            "fixme",
            "todo",
            "unknown",
            "misc",
            "other",
            "none",
            "n/a",
            "na",
            "spotify",
            "musicbrainz",
            "discogs",
            "allmusic",
            "wikipedia"
        )
    }

    fun normalizeTag(raw: String): String? {
        if (raw.isBlank()) return null
        if (raw.any { it.isISOControl() && !it.isWhitespace() }) return null
        if (URL_OR_HANDLE_REGEX.containsMatchIn(raw)) return null

        val normalized = raw
            .trim()
            .lowercase(Locale.ROOT)
            .replace(SEPARATOR_REGEX, " ")
            .trim { !it.isLetterOrDigit() }

        if (normalized.length < MIN_TAG_LENGTH || normalized.length > MAX_TAG_LENGTH) {
            return null
        }
        if (!normalized.any { it.isLetter() }) {
            return null
        }
        if (normalized in NOISE_TAGS) {
            return null
        }
        return normalized
    }

    fun normalizeAndCap(rawTags: List<String>, maxCount: Int = 5): List<String> {
        if (maxCount <= 0) return emptyList()
        val deduped = LinkedHashSet<String>()
        for (raw in rawTags) {
            val normalized = normalizeTag(raw) ?: continue
            deduped.add(normalized)
            if (deduped.size >= maxCount) break
        }
        return deduped.toList()
    }
}
