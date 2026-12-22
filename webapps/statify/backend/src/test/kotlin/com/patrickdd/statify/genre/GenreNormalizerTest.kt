package com.patrickdd.statify.genre

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class GenreNormalizerTest {

    private val normalizer = GenreNormalizer()

    @Test
    fun `normalizeTag lowercases and trims standard genre names`() {
        assertEquals("shoegaze", normalizer.normalizeTag("  Shoegaze  "))
        assertEquals("dream pop", normalizer.normalizeTag("Dream Pop"))
    }

    @Test
    fun `normalizeTag canonicalizes hyphens underscores dashes and whitespace identically`() {
        val variants = listOf(
            "Hip-Hop",
            "hip  hop",
            "hip_hop",
            "HIP--HOP",
            "hip\u2013hop",
            "hip\u2014hop",
            "  hip\thop  "
        )
        variants.forEach { raw ->
            assertEquals("hip hop", normalizer.normalizeTag(raw), "Failed for variant: '$raw'")
        }
    }

    @Test
    fun `normalizeTag preserves valid internal punctuation and strips edge noise`() {
        assertEquals("r&b", normalizer.normalizeTag("R&B"))
        assertEquals("drum & bass", normalizer.normalizeTag("Drum & Bass"))
        assertEquals("rock 'n' roll", normalizer.normalizeTag("Rock 'n' Roll"))
        assertEquals("90s rock", normalizer.normalizeTag("90s Rock"))
        assertEquals("dream pop", normalizer.normalizeTag("#Dream-Pop!"))
    }

    @Test
    fun `normalizeTag rejects blank purely numeric short overlong URLs control chars and noise`() {
        val rejected = listOf(
            "",
            "   ",
            "---",
            "___",
            "a",
            "2024",
            "1990",
            "a".repeat(GenreNormalizer.MAX_TAG_LENGTH + 1),
            "https://example.com/genre",
            "www.musicbrainz.org",
            "@artist",
            "rock\u0000pop",
            "seen live",
            "Seen-Live",
            "seen_live",
            "favorites",
            "favourites",
            "fixme",
            "unknown",
            "spotify",
            "n/a"
        )
        rejected.forEach { raw ->
            assertNull(normalizer.normalizeTag(raw), "Expected rejection for: '$raw'")
        }
    }

    @Test
    fun `normalizeAndCap deduplicates canonical equivalents preserving first-seen order`() {
        val result = normalizer.normalizeAndCap(
            listOf("Hip-Hop", "Shoegaze", "hip  hop", "hip_hop", "Dream-Pop", "DREAM POP")
        )
        assertEquals(listOf("hip hop", "shoegaze", "dream pop"), result)
    }

    @Test
    fun `normalizeAndCap filters noise before applying cap`() {
        val result = normalizer.normalizeAndCap(
            listOf("seen live", "2024", "", "Indie-Rock", "Post-Punk", "Shoegaze", "Noise Pop"),
            maxCount = 3
        )
        assertEquals(listOf("indie rock", "post punk", "shoegaze"), result)
    }

    @Test
    fun `normalizeAndCap handles default cap of 5 and non-positive cap`() {
        val tags = listOf("rock", "pop", "jazz", "soul", "funk", "blues", "metal")
        assertEquals(listOf("rock", "pop", "jazz", "soul", "funk"), normalizer.normalizeAndCap(tags))
        assertEquals(emptyList<String>(), normalizer.normalizeAndCap(tags, maxCount = 0))
        assertEquals(emptyList<String>(), normalizer.normalizeAndCap(tags, maxCount = -1))
        assertEquals(emptyList<String>(), normalizer.normalizeAndCap(emptyList()))
    }
}
