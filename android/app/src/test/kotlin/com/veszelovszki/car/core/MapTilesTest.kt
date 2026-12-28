package com.veszelovszki.car.core

import com.sun.net.httpserver.Headers
import com.sun.net.httpserver.HttpServer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.net.InetSocketAddress
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/** Never the real tile server: the picture and the server are made up. */
class MapTilesTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val asked = mutableListOf<Pair<String, Headers>>()
    private var status = 200
    private var headers = mapOf("Cache-Control" to "max-age=1000", "ETag" to "\"one\"", "Last-Modified" to "Mon, 28 Dec 2026 10:00:00 GMT")
    private var picture = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 1, 2, 3)
    private val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            asked += exchange.requestURI.path to exchange.requestHeaders
            headers.forEach(exchange.responseHeaders::add)
            exchange.sendResponseHeaders(status, if (status == 200) picture.size.toLong() else -1)
            if (status == 200) exchange.responseBody.use { it.write(picture) }
            exchange.close()
        }
        start()
    }
    private var maxBytes = 5_000_000L
    private val cache by lazy { File(folder.root, "tiles") }
    private fun tiles() =
        MapTiles(cache, "0.6.0", clock, { log += it }, "http://127.0.0.1:${http.address.port}/{z}/{x}/{y}.png", maxBytes)
    private val square = Spot(51.508, -0.1281, 10.0)
    private val tile = Tile.of(square, 16)

    @After fun close() = http.stop(0)

    @Test fun `says who's asking, and nothing the policy forbids`() {
        assertArrayEquals(picture, tiles().get(tile))
        val (path, headers) = asked.single()
        assertEquals("/16/32744/21792.png", path)
        assertEquals(listOf("car-logger/0.6.0 (+https://github.com/vdavid/car-logger)"), headers["User-Agent"])
        for (name in listOf("Referer", "Cache-Control", "Pragma", "If-None-Match", "If-Modified-Since", "Cookie")) assertNull(name, headers[name])
        assertEquals("https://tile.openstreetmap.org/{z}/{x}/{y}.png", MapTiles.URL)
    }

    @Test fun `keeps a tile as long as the server says, across restarts, and then asks whether it changed`() {
        tiles().get(tile)
        clock.pass(999_000)
        assertArrayEquals(picture, tiles().get(tile))
        assertEquals(1, asked.size)

        clock.pass(2_000)
        status = 304
        assertArrayEquals(picture, tiles().get(tile))
        assertEquals(listOf("\"one\""), asked[1].second["If-None-Match"])
        assertEquals(listOf("Mon, 28 Dec 2026 10:00:00 GMT"), asked[1].second["If-Modified-Since"])
        assertArrayEquals(picture, tiles().get(tile))
        assertEquals("fresh again", 2, asked.size)
    }

    private fun freshFor(vararg said: Pair<String, String>): Long {
        cache.deleteRecursively()
        headers = mapOf(*said)
        tiles().get(tile)
        val about = cache.listFiles()!!.single { it.extension == "txt" }
        return (about.readLines()[0].toLong() - clock.wall()) / 1_000
    }

    @Test fun `reads every way to say how long, and takes a week when there's none`() {
        val week = 7 * 86_400L
        assertEquals(week, freshFor())
        assertEquals(week, freshFor("Cache-Control" to "public", "Expires" to "soon"))
        assertEquals(500, freshFor("Cache-Control" to "public, max-age=700, stale-if-error=9", "Age" to "200"))
        assertEquals(0, freshFor("Cache-Control" to "no-cache, max-age=700"))
        // This server puts the real time in `Date`, while the phone's clock is elsewhere.
        val inAnHour = DateTimeFormatter.RFC_1123_DATE_TIME.format(ZonedDateTime.now(ZoneOffset.UTC).plusHours(1))
        assertEquals(3_600.0, freshFor("Expires" to inAnHour).toDouble(), 5.0)
    }

    @Test fun `an old tile beats none, and trouble leaves the server alone for a while`() {
        val tiles = tiles()
        tiles.get(tile)
        clock.pass(2_000_000)
        status = 429
        assertArrayEquals(picture, tiles.get(tile))
        assertNull(tiles.get(tile.copy(x = tile.x + 1)))
        assertEquals(2, asked.size)
        clock.pass(61 * 60_000)
        status = 200
        assertNotNull(tiles.get(tile.copy(x = tile.x + 1)))
    }

    @Test fun `without a network there's no picture, and the log doesn't say where the car is`() {
        http.stop(0)
        val tiles = tiles()
        repeat(6) { assertNull(tiles.get(tile)) }
        status = 200
        assertEquals("one try", 1, log.size)
        assertFalse(log.toString(), Regex("\\d{4}").containsMatchIn(log.toString()))
        assertFalse("327" in "$tile")
    }

    @Test fun `a login page isn't a map`() {
        picture = "<html>Welcome to the hotel".toByteArray()
        assertNull(tiles().get(tile))
        assertTrue(cache.listFiles().isNullOrEmpty())
    }

    @Test fun `the cache stays small, and the oldest go first`() {
        maxBytes = 3L * picture.size
        val tiles = tiles()
        for (i in 0..4) {
            clock.pass(1_000)
            tiles.get(tile.copy(x = tile.x + i))
        }
        clock.pass(1_000)
        tiles.get(tile.copy(x = tile.x + 2))
        assertEquals(5, asked.size)
        assertEquals((2..4).map { "16-${tile.x + it}-${tile.y}" }.toSet(), cache.listFiles()!!.map { it.nameWithoutExtension }.toSet())
    }

    @Test fun `only what's around the spot, at the map's own zooms`() {
        assertTrue(tile.isAround(square))
        assertTrue(tile.copy(x = tile.x + 2, y = tile.y - 2).isAround(square))
        assertFalse(tile.copy(x = tile.x + 3).isAround(square))
        assertFalse(Tile.of(square, 17).isAround(square))
        assertEquals(Tile(16, 32744, 21792), Tile.parse("/tiles/16/32744/21792.png"))
        for (path in listOf(null, "/tiles/16/1/2.jpg", "/tiles/16/-1/2.png", "/x/tiles/16/1/2.png", "/tiles/16/1/99999999.png")) assertNull(path, Tile.parse(path))
    }
}
