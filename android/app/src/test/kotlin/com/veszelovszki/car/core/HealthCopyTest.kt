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
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList

/** What it shares with [HistoryCopy] is in that one's test. */
@RunWith(RobolectricTestRunner::class)
class HealthCopyTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val asked = CopyOnWriteArrayList<String>()
    private var status = 200
    private var answer = """{"drives":[{"id":"a","from":1,"to":2,"movingS":600}]}"""
    private val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            asked += "${exchange.requestMethod} ${exchange.requestURI} ${exchange.requestHeaders.getFirst("Authorization")}"
            val body = answer.toByteArray()
            exchange.sendResponseHeaders(status, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        start()
    }
    private val store by lazy { Store.open(File(folder.root, "samples.db")) { log += it } }
    private fun health(token: String = "secret") = HealthCopy(File(folder.root, "health.json"), "http://127.0.0.1:${http.address.port}", token, store, clock) { log += it }
    private fun HealthCopy.json() = JSONObject(page())

    @After fun close() = http.stop(0)

    private fun flow(raw: String) {
        clock.pass(60_000)
        store.record(clock.wall(), listOf(Reading("raw_7e0_0631", text = "BD17${raw}0064FFFF", isRaw = true)))
    }

    @Test fun `the last copy stays for offline, with its time`() {
        assertTrue(health().refresh())
        assertEquals("GET /v1/health Bearer secret", asked.single())
        val fetchedAt = clock.wall()
        clock.pass(5_000)
        status = 500
        flow("07D0")
        store.confirm(store.unconfirmed(1), clock.wall()) // An upload, so there's a reason to ask.
        val health = health()
        assertEquals("after a restart", 600, health.json().getJSONArray("drives").getJSONObject(0).getInt("movingS"))
        assertFalse(health.json().has("problem"))
        assertTrue(health.refresh())
        assertEquals("The NAS has a problem.", health.json().getString("problem"))
        assertEquals(fetchedAt, health.json().getLong("fetchedAt"))
        assertEquals(1, health.json().getJSONArray("drives").length())
        assertTrue(log.none { "secret" in it })
    }

    @Test fun `the phone reads the self-tests that it still has by itself`() {
        val health = health(token = "")
        assertEquals(0, health.json().getJSONArray("tests").length())
        flow("07D0")
        flow("0700")
        val tests = health.json().getJSONArray("tests")
        assertEquals(listOf(20.0, 17.92), List(tests.length()) { tests.getJSONObject(it).getDouble("value") })
        assertEquals(clock.wall(), tests.getJSONObject(1).getLong("ts"))
        assertEquals(0, health.json().getJSONArray("drives").length())
        assertTrue(asked.isEmpty())
    }

    @Test fun `an older server doesn't have it, and an odd answer changes nothing`() {
        status = 404
        val health = health()
        assertTrue(health.refresh())
        assertEquals("The NAS doesn’t offer the car’s health yet. It needs an update.", health.json().getString("problem"))
        status = 200
        for (odd in listOf("[]", "{}", """{"drives":[1]}""", answer.dropLast(3))) {
            answer = odd
            assertTrue(health.refresh())
            assertEquals("The app couldn’t read the NAS’s answer.", health.json().getString("problem"))
            assertEquals(0, health.json().getJSONArray("drives").length())
        }
    }
}
