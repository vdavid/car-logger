package com.veszelovszki.car.core

import com.sun.net.httpserver.HttpServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.GZIPOutputStream

@RunWith(RobolectricTestRunner::class)
class HistoryCopyTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val asked = CopyOnWriteArrayList<String>()
    private var status = 200
    private var answer = """{"through":0,"drives":[],"adapter":[]}"""
    private val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            asked += "${exchange.requestMethod} ${exchange.requestURI} ${exchange.requestHeaders.getFirst("Authorization")}"
            val body = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(answer.toByteArray()) } }.toByteArray()
            exchange.responseHeaders.add("Content-Encoding", "gzip")
            exchange.sendResponseHeaders(status, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        start()
    }
    private val file by lazy { File(folder.root, "history.json") }
    private val store by lazy { Store.open(File(folder.root, "samples.db")) { log += it } }
    private fun history(token: String = "secret") = HistoryCopy(file, "http://127.0.0.1:${http.address.port}", token, store, clock) { log += it }
    private fun HistoryCopy.json() = JSONObject(page())
    private fun JSONObject.drives() = getJSONArray("drives").let { all -> List(all.length(), all::getJSONObject) }
    private fun JSONObject.volts() = getJSONObject("v12").getLong("n")

    @After fun close() = http.stop(0)

    private fun record(volts: Double) {
        clock.pass(60_000)
        store.record(clock.wall(), listOf(Reading("battery_12v", num = volts)))
    }

    /** What the server would make of everything it has. */
    private fun serverHas(through: Long) {
        val all = store.drivesAbove(0).map(DriveHistory::reduce)
        answer = """{"through":$through,"drives":[${all.joinToString()}],"adapter":[[1000,12600,null,null]]}"""
    }

    @Test fun `without a server, it's what the phone has`() {
        record(14.5)
        val history = history(token = "")
        assertFalse(history.refresh())
        assertEquals(1, history.json().drives().single().volts())
        assertFalse(history.json().has("problem"))
        assertTrue(asked.isEmpty() && log.isEmpty())
    }

    @Test fun `each sample counts once, whether it's on the server, on the phone, or on both`() {
        record(14.5)
        record(14.6)
        serverHas(through = 2)
        val history = history()
        assertTrue(history.refresh())
        assertEquals("GET /v1/history?device=${store.device} Bearer secret", asked.single())
        assertEquals("both", 2, history.json().drives().single().volts())
        record(14.7)
        assertEquals("one more on the phone", 3, history.json().drives().single().volts())
        store.confirm(store.unconfirmed(2), clock.wall())
        store.delete(store.confirmedOnce(2, clock.wall() + Store.RESEND_AFTER_MS))
        assertEquals("two are gone from the phone", 3, history.json().drives().single().volts())
        clock.pass(3_600_000)
        record(14.4)
        val drives = history.json().drives()
        assertEquals(listOf(3L, 1L), drives.map { it.volts() })
        assertEquals(1, history.json().getJSONArray("adapter").length())
    }

    @Test fun `it stays for offline, across restarts, and whatever goes wrong`() {
        record(14.5)
        serverHas(through = 1)
        history().refresh()
        val fetchedAt = clock.wall()
        clock.pass(5_000)
        for ((code, body) in listOf(500 to "{}", 401 to "{}", 200 to "[]", 200 to "{\"through\":1,\"drives\":[{}],\"adapter\":[]}", 200 to answer.dropLast(9))) {
            status = code
            answer = body
            val history = history()
            store.confirm(store.unconfirmed(1), clock.wall()) // An upload, so there's a reason to ask.
            record(14.5)
            assertTrue(history.refresh())
            val page = history.json()
            assertTrue("$code: $page", page.getString("problem").isNotEmpty())
            assertEquals(fetchedAt, page.getLong("fetchedAt"))
            assertTrue(page.drives().single().volts() > 1)
        }
        assertTrue(log.none { "secret" in it || store.device in it })
    }

    @Test fun `an older server doesn't have it, and the phone's part still shows`() {
        record(14.5)
        for (code in listOf(404, 403)) {
            status = code
            val history = history()
            history.refresh()
            assertTrue(history.json().getString("problem").contains("needs an update"))
            assertEquals(1, history.json().drives().size)
        }
        assertFalse(file.exists())
    }

    @Test fun `it asks again only after an upload, or a failure`() {
        record(14.5)
        store.confirm(store.unconfirmed(1), clock.wall())
        val history = history()
        clock.pass(1)
        assertTrue(history.refresh())
        assertFalse(history.refresh())
        assertEquals(1, asked.size)
        clock.pass(1_000)
        store.confirm(emptyList(), clock.wall())
        status = 500
        assertTrue(history.refresh())
        assertTrue(history.refresh())
        assertEquals(3, asked.size)
    }

    @Test fun `a damaged copy is none`() {
        file.writeText("12\n{\"through\":")
        record(14.5)
        assertEquals(1, history().json().drives().size)
        assertTrue(log.single().contains("unreadable"))
    }
}
