package com.veszelovszki.car.core

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asinh
import kotlin.math.floor
import kotlin.math.tan

data class Tile(val z: Int, val x: Int, val y: Int) {
    /** The page draws the spot in the middle, so it needs nothing further away. */
    fun isAround(spot: Spot) = z in ZOOMS && of(spot, z).let { abs(it.x - x) <= REACH && abs(it.y - y) <= REACH }

    override fun toString() = "a map tile" // Its numbers would tell where the car is.

    companion object {
        private val ZOOMS = 14..16
        private const val REACH = 2
        private val path = Regex("/tiles/(\\d{1,2})/(\\d{1,7})/(\\d{1,7})\\.png")

        fun of(spot: Spot, z: Int): Tile {
            val size = (1 shl z).toDouble()
            val y = (1 - asinh(tan(spot.lat * PI / 180)) / PI) / 2
            return Tile(z, floor((spot.lon + 180) / 360 * size).toInt(), floor(y * size).toInt())
        }

        fun parse(path: String?): Tile? =
            path?.let(Tile.path::matchEntire)?.destructured?.let { (z, x, y) -> Tile(z.toInt(), x.toInt(), y.toInt()) }
    }
}

/**
 * The few pictures the little map is made of, from OpenStreetMap's own servers, by their rules:
 * https://operations.osmfoundation.org/policies/tiles/. Call it only for what's on the screen right now: fetching ahead or in
 * the background is forbidden there. It says who's asking, and keeps each tile for as long as the server wants.
 */
class MapTiles(
    private val folder: File,
    version: String,
    private val clock: Clock,
    private val log: (String) -> Unit,
    private val url: String = URL,
    private val maxBytes: Long = 5_000_000,
) {
    private val userAgent = "car-logger/$version (+https://github.com/vdavid/car-logger)"

    /** After trouble, nobody asks the server until then. */
    private var quietUntil = Long.MIN_VALUE

    private class Kept(val expiresAt: Long, val etag: String, val modified: String)

    /** Blocks. One at a time, so the server never gets a burst. Null when there's no picture to show. */
    @Synchronized
    fun get(tile: Tile): ByteArray? {
        val picture = File(folder, "${tile.z}-${tile.x}-${tile.y}.png")
        return try {
            val kept = kept(picture)
            if (kept != null && clock.wall() < kept.expiresAt) read(picture)
            else fetch(tile, picture, kept) ?: kept?.let { read(picture) } // An old map beats none.
        } catch (e: IOException) {
            // The message may hold the tile's numbers.
            log("Map: ${e.javaClass.simpleName}")
            null
        }
    }

    private fun read(picture: File): ByteArray {
        picture.setLastModified(clock.wall()) // The least recently seen go first.
        return picture.readBytes()
    }

    private fun kept(picture: File): Kept? {
        val about = about(picture)
        if (!picture.exists() || !about.exists()) return null
        val lines = about.readLines()
        return Kept(lines.getOrNull(0)?.toLongOrNull() ?: 0, lines.getOrElse(1) { "" }, lines.getOrElse(2) { "" })
    }

    private fun about(picture: File) = File(picture.path.removeSuffix(".png") + ".txt")

    private fun fetch(tile: Tile, picture: File, kept: Kept?): ByteArray? {
        if (clock.mono() < quietUntil) return null
        val address = url.replace("{z}", "${tile.z}").replace("{x}", "${tile.x}").replace("{y}", "${tile.y}")
        // `useCaches = false` would send `Cache-Control: no-cache`, which the policy forbids.
        val connection = URI(address).toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("User-Agent", userAgent)
            connection.setRequestProperty("Accept", "image/png")
            if (kept != null && kept.etag.isNotEmpty()) connection.setRequestProperty("If-None-Match", kept.etag)
            if (kept != null && kept.modified.isNotEmpty()) connection.setRequestProperty("If-Modified-Since", kept.modified)
            when (val status = connection.responseCode) {
                304 -> {
                    if (kept == null) return null
                    keep(picture, Kept(expiry(connection), connection.getHeaderField("ETag") ?: kept.etag,
                        connection.getHeaderField("Last-Modified") ?: kept.modified))
                    return read(picture)
                }
                200 -> {
                    val bytes = connection.inputStream.use(::readAll)
                    if (!bytes.take(PNG.size).toByteArray().contentEquals(PNG)) return trouble("not a picture", BUSY_MS)
                    val about = Kept(expiry(connection), connection.getHeaderField("ETag").orEmpty(), connection.getHeaderField("Last-Modified").orEmpty())
                    store(picture, bytes, about)
                    return bytes
                }
                else -> {
                    val wanted = connection.getHeaderField("Retry-After")?.toLongOrNull()?.times(1_000) ?: 0
                    return trouble("the server said $status", maxOf(wanted, if (status < 500) REFUSED_MS else BUSY_MS))
                }
            }
        } catch (e: IOException) {
            return trouble(e.javaClass.simpleName, OFFLINE_MS)
        } finally {
            connection.disconnect()
        }
    }

    private fun trouble(what: String, quietMs: Long): ByteArray? {
        log("Map: $what")
        quietUntil = clock.mono() + quietMs
        return null
    }

    private fun readAll(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(16_384)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) return out.toByteArray()
            out.write(buffer, 0, count)
            if (out.size() > MAX_TILE_BYTES) throw IOException("too big")
        }
    }

    /** A full disk costs the cache, and the picture still shows. */
    private fun store(picture: File, bytes: ByteArray, about: Kept) {
        try {
            folder.mkdirs()
            // Without the text file next to it, a picture cut off halfway doesn't count.
            about(picture).delete()
            picture.writeBytes(bytes)
            picture.setLastModified(clock.wall())
            keep(picture, about)
            trim(picture)
        } catch (e: IOException) {
            log("Map: couldn't keep a tile (${e.javaClass.simpleName})")
        }
    }

    private fun keep(picture: File, about: Kept) =
        about(picture).writeText("${about.expiresAt}\n${about.etag}\n${about.modified}\n")

    private fun trim(newest: File) {
        val pictures = folder.listFiles { file -> file.extension == "png" }.orEmpty().sortedBy { it.lastModified() }
        var bytes = pictures.sumOf { it.length() }
        for (old in pictures) {
            if (bytes <= maxBytes) return
            if (old == newest) continue
            bytes -= old.length()
            old.delete()
            about(old).delete()
        }
    }

    /** What the server says, or a week if it says nothing readable. */
    private fun expiry(connection: HttpURLConnection): Long {
        val now = clock.wall()
        val control = connection.getHeaderField("Cache-Control").orEmpty().lowercase().split(',').map { it.trim() }
        if ("no-cache" in control || "no-store" in control) return now
        val maxAge = control.firstNotNullOfOrNull { it.removePrefix("max-age=").takeIf { rest -> rest != it }?.toLongOrNull() }
        if (maxAge != null) return now + (maxAge - (connection.getHeaderField("Age")?.toLongOrNull() ?: 0)).coerceIn(0, YEAR_S) * 1_000
        val expires = date(connection.getHeaderField("Expires")) ?: return now + WEEK_MS
        // By the server's own clock, since the phone's may be off.
        return now + (expires - (date(connection.getHeaderField("Date")) ?: now)).coerceIn(0, YEAR_S * 1_000)
    }

    private fun date(text: String?): Long? = try {
        text?.let { ZonedDateTime.parse(it, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli() }
    } catch (_: DateTimeParseException) {
        null
    }

    companion object {
        /** The one place that says where the map comes from. */
        const val URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        private val PNG = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte())
        private const val MAX_TILE_BYTES = 1_000_000
        private const val WEEK_MS = 7 * 24 * 60 * 60_000L
        private const val YEAR_S = 365 * 24 * 60 * 60L
        private const val OFFLINE_MS = 20_000L
        private const val BUSY_MS = 10 * 60_000L
        private const val REFUSED_MS = 60 * 60_000L
    }
}
