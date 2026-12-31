package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

/** All answers in here are made up. */
@RunWith(RobolectricTestRunner::class)
class SelfTestsTest {
    private val golden = JSONObject(File("../../catalog/self-tests-golden.json").readText())
    private fun JSONArray.objects() = List(length(), ::getJSONObject)

    @Test fun `reads them like the server`() {
        for (answer in golden.getJSONArray("answers").objects()) {
            val key = "raw_7e0_06" + answer.getString("monitor").lowercase()
            val got = SelfTests.json(listOf(Triple(5L, key, answer.getString("hex")))).objects()
            val want = answer.getJSONArray("tests").objects()
            assertEquals("$answer", want.size, got.size)
            for ((w, g) in want.zip(got)) {
                assertEquals(w.keys().asSequence().toSet() + "ts", g.keys().asSequence().toSet())
                for (name in w.keys()) {
                    val value = w.get(name)
                    if (value is Number) assertEquals(value.toDouble(), g.getDouble(name), 1e-12) else assertEquals(value, g.get(name))
                }
            }
        }
        val scales = golden.getJSONArray("ofThousand").let { all -> List(all.length(), all::getJSONArray) }
        assertEquals(SelfTests.knownScales, scales.map { it.getString(0).toInt(16) }.toSet())
        for (scale in scales) {
            val answer = "BD${scale.getString(0)}03E803E803E8".chunked(2).map { it.toInt(16).toByte() }.toByteArray()
            val result = SelfTests.read(0x31, answer).single()
            assertEquals(scale.getString(1), result.unit)
            assertEquals(scale.getDouble(2), result.value, 1e-12)
        }
    }

    @Test fun `a result that the car only repeats counts once`() {
        fun flow(ts: Long, raw: String) = Triple(ts, "raw_7e0_0631", "BD17${raw}0064FFFF")
        val all = SelfTests.json(listOf(flow(1, "07D0"), flow(2, "07D0"), flow(3, "0700"), Triple(4, "raw_7e0_0600", "C0000001"), flow(5, "07D0")))
        assertEquals(listOf(1L, 3L, 5L), all.objects().map { it.getLong("ts") })
    }

    private val clock = FakeClock()
    private val catalog = Catalog.parse(File("../../catalog/signals.json").readText(), privateCatalog)
    private val selfTests = catalog.requests.filter { it.isSelfTest && !it.isCandidate }.map { "$it" }

    /** When each request went out, in seconds. The car says that the test behind [unrun] hasn't run. */
    private fun drive(minutes: Long, unrun: String? = null, coolant: (second: Long) -> Int): Map<String, List<Long>> {
        val start = clock.mono()
        val answers = catalog.requests.associateBy { "$it" }
        val elm = FakeElm(clock, { ecu, command ->
            val request = answers["$ecu $command"]
            val second = (clock.mono() - start) / 1_000
            "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2) + when {
                request == null -> "00" // No fault codes.
                command == "010D" -> "%02X".format(30 + second % 9)
                command == "0105" -> "%02X".format(coolant(second) + 40)
                command == "2128" -> "05CCDB"
                command.startsWith("01") -> "10101010"
                "$request" == unrun -> "BD17000000000000"
                request.isSelfTest -> "BD1707D00064FFFF"
                else -> "20".repeat(24)
            }
        }, davids = VLinkAdapter(Random(3)))
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), catalog.subAddresses, catalog.plain, sleep = clock::sleep)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) {}
            override fun answered(ts: Long) {}
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {}
            override fun log(line: String) {}
        }
        session.initialize()
        Poller(session, catalog, clock, events).run({ clock.mono() - start >= minutes * 60_000 }, { false })
        session.close()
        elm.disconnect()
        return elm.asked.zip(elm.sentAt).groupBy({ it.first }, { (it.second - start) / 1_000 })
    }

    @Test fun `they're read once the engine is warm, and rarely after that`() {
        assertEquals("what this car is known to have", 9, selfTests.size)
        val asked = drive(minutes = 20) { second -> if (second < 300) 40 else 75 }
        for (test in selfTests) {
            val times = asked[test].orEmpty()
            assertTrue("$test: $times", times.size == 2 && times[0] in 300..420 && times[1] - times[0] in 600..720)
        }
        val gaps = asked.getValue("7E0 010D").zipWithNext { a, b -> b - a }
        assertTrue("the speed waited ${gaps.max()} s", gaps.max() <= 2)
    }

    @Test fun `a cold engine isn't asked, and a test that hasn't run yet is looked at again soon`() {
        assertTrue(drive(minutes = 12) { 50 }.keys.none { it in selfTests })
        val asked = drive(minutes = 10, unrun = "7E0 0631") { 80 }
        val times = asked.getValue("7E0 0631")
        assertTrue("$times", times.size in 3..4)
        assertEquals(1, asked.getValue("7E0 0621").size)
    }
}
