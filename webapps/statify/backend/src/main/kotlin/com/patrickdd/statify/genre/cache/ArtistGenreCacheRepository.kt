package com.patrickdd.statify.genre.cache

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.ObjectMapper
import com.patrickdd.statify.genre.CachedArtistGenres
import jakarta.annotation.PreDestroy
import org.springframework.beans.factory.annotation.Value
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.core.PreparedStatementSetter
import org.springframework.jdbc.core.RowMapper
import org.springframework.jdbc.datasource.SingleConnectionDataSource
import org.springframework.stereotype.Repository
import org.sqlite.SQLiteConfig
import org.sqlite.SQLiteDataSource
import java.nio.file.Files
import java.nio.file.Path
import java.sql.ResultSet
import java.util.concurrent.locks.ReentrantLock
import javax.sql.DataSource
import kotlin.concurrent.withLock

interface ArtistGenreCacheRepository {
    fun findValidByArtistIds(artistIds: Collection<String>, nowEpochSec: Long): Map<String, CachedArtistGenres>
    fun upsert(entry: CachedArtistGenres)
}

@Repository
class SqliteArtistGenreCacheRepository(
    @Value("\${statify.cache.sqlite-path:./data/statify-genres.db}")
    private val sqlitePath: String,
    private val objectMapper: ObjectMapper
) : ArtistGenreCacheRepository {

    private val isInMemory: Boolean = sqlitePath == IN_MEMORY_PATH
    private val writeLock = ReentrantLock()
    private val dataSource: DataSource = createDataSource()
    private val jdbcTemplate = JdbcTemplate(dataSource)

    init {
        jdbcTemplate.execute("PRAGMA journal_mode=WAL;")
        jdbcTemplate.execute("PRAGMA busy_timeout=$BUSY_TIMEOUT_MS;")
        jdbcTemplate.execute(CREATE_TABLE_SQL)
    }

    override fun findValidByArtistIds(
        artistIds: Collection<String>,
        nowEpochSec: Long
    ): Map<String, CachedArtistGenres> {
        if (artistIds.isEmpty()) {
            return emptyMap()
        }

        val distinctIds = artistIds.distinct()
        val queryBlock = {
            val result = LinkedHashMap<String, CachedArtistGenres>(distinctIds.size)
            for (chunk in distinctIds.chunked(SQLITE_IN_CHUNK_SIZE)) {
                val placeholders = chunk.joinToString(",") { "?" }
                val sql = """
                    SELECT spotify_artist_id, genres_json, source, fetched_at, expires_at
                    FROM artist_genre_cache
                    WHERE spotify_artist_id IN ($placeholders) AND expires_at > ?
                """.trimIndent()

                val rows = jdbcTemplate.query(
                    sql,
                    PreparedStatementSetter { ps ->
                        chunk.forEachIndexed { index, id ->
                            ps.setString(index + 1, id)
                        }
                        ps.setLong(chunk.size + 1, nowEpochSec)
                    },
                    RowMapper { rs, _ -> mapRow(rs) }
                )

                for (row in rows) {
                    result[row.spotifyArtistId] = row
                }
            }
            result
        }

        return if (isInMemory) {
            writeLock.withLock(queryBlock)
        } else {
            queryBlock()
        }
    }

    override fun upsert(entry: CachedArtistGenres) {
        val genresJson = objectMapper.writeValueAsString(entry.genres)
        writeLock.withLock {
            jdbcTemplate.update(
                UPSERT_SQL,
                PreparedStatementSetter { ps ->
                    ps.setString(1, entry.spotifyArtistId)
                    ps.setString(2, genresJson)
                    ps.setString(3, entry.source)
                    ps.setLong(4, entry.fetchedAtEpochSec)
                    ps.setLong(5, entry.expiresAtEpochSec)
                }
            )
        }
    }

    @PreDestroy
    fun close() {
        if (dataSource is SingleConnectionDataSource) {
            dataSource.destroy()
        }
    }

    private fun createDataSource(): DataSource {
        if (!isInMemory && !sqlitePath.startsWith("file:")) {
            Path.of(sqlitePath).parent?.let { Files.createDirectories(it) }
        }

        val sqliteConfig = SQLiteConfig().apply {
            setJournalMode(SQLiteConfig.JournalMode.WAL)
            setBusyTimeout(BUSY_TIMEOUT_MS)
        }

        val sqliteDataSource = SQLiteDataSource(sqliteConfig).apply {
            url = "jdbc:sqlite:$sqlitePath"
        }

        return if (isInMemory) {
            SingleConnectionDataSource(sqliteDataSource.connection, true)
        } else {
            sqliteDataSource
        }
    }

    private fun mapRow(rs: ResultSet): CachedArtistGenres {
        val genresJson = rs.getString("genres_json")
        val genres: List<String> = objectMapper.readValue(genresJson, STRING_LIST_TYPE)
        return CachedArtistGenres(
            spotifyArtistId = rs.getString("spotify_artist_id"),
            genres = genres,
            source = rs.getString("source"),
            fetchedAtEpochSec = rs.getLong("fetched_at"),
            expiresAtEpochSec = rs.getLong("expires_at")
        )
    }

    companion object {
        private const val IN_MEMORY_PATH = ":memory:"
        private const val BUSY_TIMEOUT_MS = 5000
        private const val SQLITE_IN_CHUNK_SIZE = 500

        private val STRING_LIST_TYPE = object : TypeReference<List<String>>() {}

        private val CREATE_TABLE_SQL = """
            CREATE TABLE IF NOT EXISTS artist_genre_cache (
                spotify_artist_id TEXT PRIMARY KEY,
                genres_json TEXT NOT NULL,
                source TEXT NOT NULL,
                fetched_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            )
        """.trimIndent()

        private val UPSERT_SQL = """
            INSERT INTO artist_genre_cache (spotify_artist_id, genres_json, source, fetched_at, expires_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(spotify_artist_id) DO UPDATE SET
                genres_json = excluded.genres_json,
                source = excluded.source,
                fetched_at = excluded.fetched_at,
                expires_at = excluded.expires_at
        """.trimIndent()
    }
}
