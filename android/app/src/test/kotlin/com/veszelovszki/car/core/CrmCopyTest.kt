package com.veszelovszki.car.core

import com.sun.net.httpserver.Headers
import com.sun.net.httpserver.HttpServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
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

/** Never the real CRM: the server and everything it says are made up. */
@RunWith(RobolectricTestRunner::class)
class CrmCopyTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val asked = CopyOnWriteArrayList<Pair<String, Headers>>()
    private var status = 200
    private var answer = answer("one")
    private var isZipped = true
    private var whileAnswering = {}
    private val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            asked += "${exchange.requestMethod} ${exchange.requestURI}" to exchange.requestHeaders
            whileAnswering()
            val body = if (isZipped) zip(answer) else answer.toByteArray()
            if (isZipped) exchange.responseHeaders.add("Content-Encoding", "gzip")
            exchange.sendResponseHeaders(status, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        start()
    }
    private val url = "http://127.0.0.1:${http.address.port}"
    private val file by lazy { File(folder.root, "crm.json") }
    private fun crm(url: String = this.url, token: String = "secret") = CrmCopy(file, url, token, clock) { log += it }
    private fun CrmCopy.opened() = refresh(CrmCopy.FRESH_MS) { false }

    private fun zip(text: String) = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(text.toByteArray()) } }.toByteArray()

    private fun answer(comment: String) = """{"generated_at":"2026-03-10T12:00:00Z","maintenance":[{"id":"1","name":"oil change",
        "state":"soon","tone":"warn","currency":"SEK","mystery":[1]}],"service":[{"on":"2025-03-20","category":"service/oil change",
        "comment":"$comment","cost":480.5,"currency":"SEK"}],"fuelings":[{"on":"2026-03-01","liters":35,"currency":"SEK"}],
        "summary":{"per_km":[],"categories":[],"years":[]},"new_field":{"a":1}}"""

    private fun CrmCopy.comment(): String? =
        JSONObject(page!!).optJSONObject("car")?.getJSONArray("service")?.getJSONObject(0)?.getString("comment")
    private fun CrmCopy.problem() = JSONObject(page!!).optString("problem")

    @After fun close() = http.stop(0)

    @Test fun `without the settings it does nothing and says nothing`() {
        file.writeText("1\n${answer("left over")}")
        for (off in listOf(crm(url = ""), crm(token = ""))) {
            off.opened()
            assertFalse(off.isOn)
            assertNull(off.page)
        }
        assertTrue(asked.isEmpty() && log.isEmpty())
    }

    @Test fun `knows the owner's notes, and minds no odd one`() {
        answer = """{"generated_at":"x","maintenance":[{"name":"a","state":"ok","tone":"calm","how_to":"see https://example.com/a"},
            {"name":"b","state":"ok","tone":"calm","how_to":5},{"name":"c","state":"ok","tone":"calm"}],"service":[],"fuelings":[],
            "summary":{"per_km":[],"categories":[],"years":[]}}"""
        val crm = crm()
        assertEquals(emptyList<String>(), crm.notes)
        crm.opened()
        assertEquals(listOf("see https://example.com/a"), crm.notes)
        assertEquals("from the phone's copy too", 1, crm().notes.size)
    }

    @Test fun `asks for the one page, zipped, and keeps the answer across restarts`() {
        val crm = crm()
        assertEquals("{}", crm.page)
        crm.opened()
        val (request, headers) = asked.single()
        assertEquals("GET /api/v1/car/phone", request)
        assertEquals(listOf("Bearer secret"), headers["Authorization"])
        assertEquals(listOf("gzip"), headers["Accept-encoding"])
        assertEquals("one", crm.comment())
        assertEquals(clock.wall(), JSONObject(crm.page!!).getLong("fetchedAt"))
        assertEquals(crm.page, crm().page)
        assertEquals(emptyList<String>(), log)
        isZipped = false
        crm.refresh(0) { false }
        assertEquals("one", crm.comment())
    }

    @Test fun `the refuels come from the copy, and a guessed km is none`() {
        fun fueling(on: String, km: String) = """{"on":"$on","liters":35,"currency":"SEK"$km}"""
        fun with(vararg fuelings: String) {
            answer = answer("one").replace(Regex(""""fuelings":\[[^]]*]"""), """"fuelings":[${fuelings.joinToString()}]""")
        }
        val crm = crm()
        assertEquals(emptyList<Refuel>(), crm.refuels)
        with(fueling("2026-03-01", ""","km":2000"""), fueling("2026-02-01", ""","km":1500,"km_estimated":false"""))
        crm.opened()
        assertEquals(listOf(Refuel("2026-02-01", 1_500, 35.0), Refuel("2026-03-01", 2_000, 35.0)), crm.refuels)
        assertEquals("after a restart too", crm.refuels, crm().refuels)
        with(fueling("2026-03-01", ""","km":2000,"km_estimated":true"""), fueling("2026-02-01", ""","km":1500"""))
        crm.refresh(0) { false }
        assertEquals("the last one's km is a guess", emptyList<Refuel>(), crm.refuels)
    }

    @Test fun `a young copy is good enough when the app opens, and not after a trip`() {
        val crm = crm()
        crm.opened()
        clock.pass(CrmCopy.FRESH_MS - 1)
        val page = crm.page
        crm.opened()
        assertEquals(1, asked.size)
        assertSame("nothing new for the page", page, crm.page)
        crm.refresh(0) { false }
        assertEquals(2, asked.size)
        clock.pass(CrmCopy.FRESH_MS)
        crm.opened()
        assertEquals(3, asked.size)
        clock.setWall(1_000)
        crm.opened()
        assertEquals("a copy from the future", 4, asked.size)
    }

    @Test fun `never while driving, and setting off ends it`() {
        val crm = crm()
        crm.refresh(0) { true }
        assertTrue(asked.isEmpty())
        var isDriving = false
        whileAnswering = { isDriving = true }
        crm.refresh(0) { isDriving }
        assertEquals(1, asked.size)
        assertEquals("{}", crm.page)
        assertFalse(file.exists())
        whileAnswering = {}
        crm.refresh(0) { false }
        assertEquals("one", crm.comment())
    }

    @Test fun `no answer but a good one replaces the copy, and the log keeps quiet about what's in it`() {
        crm().opened()
        val kept = file.readText()
        val good = answer("private words")
        val bad = listOf(
            Triple(401, "{}", "key"), Triple(403, "{}", "key"), Triple(404, "{}", "no car"), Triple(302, "", "problem"), Triple(503, "{}", "problem"),
            Triple(200, "", "read"), Triple(200, "<html>private words</html>", "read"), Triple(200, "{}", "read"), Triple(200, "[]", "read"),
            Triple(200, good.dropLast(40), "read"), Triple(200, good.replace("\"tone\"", "\"hue\""), "read"),
            Triple(200, good.replace("\"service\":[", "\"service\":[7,"), "read"), Triple(200, good.replace(":35", ":\"private words\""), "read"),
            Triple(200, """{"a":""" + "[".repeat(400_000), "read"),
            Triple(200, good + " ".repeat(CrmCopy.MAX_BYTES), "too big"),
        )
        for ((code, body, words) in bad) {
            status = code
            answer = body
            val crm = crm()
            crm.refresh(0) { false }
            val about = "$code ${body.take(30)}: ${crm.problem()}"
            assertTrue(about, words in crm.problem())
            assertEquals(about, "one", crm.comment())
            assertEquals(about, kept, file.readText())
        }
        assertEquals(bad.size, asked.size - 1)
        assertFalse(log.toString(), log.any { "private" in it || "secret" in it || "127.0.0.1" in it })
    }

    @Test fun `without a network it keeps the copy, and doesn't hammer`() {
        val crm = crm()
        crm.opened()
        status = 500
        repeat(5) { crm.refresh(0) { false } }
        assertEquals("one try", 2, asked.size)
        http.stop(0)
        clock.pass(61_000)
        crm.refresh(0) { false }
        assertEquals("Can't reach the CRM right now.", crm.problem())
        assertEquals("one", crm.comment())
        assertFalse(log.toString(), log.any { "127.0.0.1" in it })
    }

    @Test fun `a problem goes away with the next good answer`() {
        status = 401
        val crm = crm()
        crm.opened()
        assertEquals("""{"problem":"The CRM doesn't accept this app's key."}""", crm.page)
        status = 200
        clock.pass(61_000)
        crm.opened()
        assertEquals("", crm.problem())
        assertEquals("one", crm.comment())
    }

    @Test fun `a crash while writing leaves the last good copy`() {
        crm().opened()
        val half = File(file.path + ".new")
        half.writeText(file.readText().take(60))
        val crm = crm()
        assertEquals("one", crm.comment())
        answer = answer("two")
        crm.refresh(0) { false }
        assertFalse(half.exists())
        assertEquals("two", crm().comment())
    }

    @Test fun `when the disk is full, the page still gets it, and the old file stays`() {
        crm().opened()
        File(file.path + ".new").mkdir() // Nothing can be written there.
        answer = answer("two")
        val crm = crm()
        crm.refresh(0) { false }
        assertEquals("two", crm.comment())
        assertTrue(crm.problem(), "couldn't keep" in crm.problem())
        assertEquals("one", crm().comment())
    }

    @Test fun `a damaged file never stops the app, and gets replaced`() {
        for (damage in listOf("", "x", "123\n{", "\u0000\u0000", "nan\n${answer("x")}")) {
            file.writeText(damage)
            clock.pass(61_000)
            val crm = crm()
            assertEquals("{}", crm.page)
            crm.opened()
            assertEquals("one", crm.comment())
        }
    }

    @Test fun `the page can't get a script instead of data`() {
        answer = answer("</script>\\u2028").trimEnd() + "); alert(1"
        val crm = crm()
        crm.opened()
        assertNotNull(crm.comment())
        assertFalse("alert" in crm.page!!)
    }
}
