package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import com.veszelovszki.car.elm.HeardLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

/** ⚠️ Every frame in here is made up from opendbc's layout. None was recorded, on this car or another. */
@RunWith(RobolectricTestRunner::class)
class BroadcastsTest {
    @get:Rule val folder = TemporaryFolder()

    private fun heard(vararg frames: String) =
        Broadcasts.readings(frames.map { HeardLine(0, it, whole = true) }).associate { it.key to (it.num ?: it.text) }

    /** `TSGN1`, gray and highlight bits, `SPDVAL1`, `SPLSGN1` and `2`, `TSGN2`, bits, `SPDVAL2`, buzzer and counter. */
    private fun rsa1(sign: Int, kmh: Int, extra: Int = 0, sign2: Int = 0, kmh2: Int = 0) =
        "489%02X00%02X%02X%02X00%02X01".format(sign, kmh, extra, sign2, kmh2)

    @Test fun `the bits count like in the frame everybody knows`() {
        // The speed, 0x0B4, is `47|16`, 0.01 km/h: 50.00 km/h is 0x1388 in bytes 5 and 6.
        val speed = Signal("x", Broadcasts.bit(47), 16, signed = false, mul = 0.01, div = 1.0, add = 0.0)
        val data = byteArrayOf(0, 0, 0, 0, 0, 0x13, 0x88.toByte(), 0)
        assertEquals(Decoded.Value(Reading("x", num = 50.0)), Decoder.value(speed, data))
        assertEquals(listOf(0, 7, 16, 28), listOf(7, 0, 23, 27).map(Broadcasts::bit))
    }

    @Test fun `a speed limit, none, and one that nobody can read`() {
        assertEquals(70.0, heard(rsa1(1, 70))["speed_limit_kmh"])
        assertEquals("none", heard(rsa1(0, 0))["speed_limit_kmh"])
        assertEquals("no limit", "none", heard(rsa1(1, 255))["speed_limit_kmh"])
        assertEquals("a circle without a number", "unknown", heard(rsa1(1, 200))["speed_limit_kmh"])
        assertEquals("another kind of sign", "unknown", heard(rsa1(9, 70))["speed_limit_kmh"])
    }

    @Test fun `a second limit for rain`() {
        val all = heard(rsa1(1, 120, extra = 5, sign2 = 1, kmh2 = 80))
        assertEquals(mapOf("speed_limit_kmh" to 120.0, "speed_limit_extra_kmh" to 80.0, "speed_limit_extra" to "rain"), all)
        assertEquals("wet", heard(rsa1(1, 120, extra = 4))["speed_limit_extra"])
        assertNull("not in the list", heard(rsa1(1, 120, extra = 9))["speed_limit_extra"])
    }

    @Test fun `other signs, from either place`() {
        assertEquals("no overtaking", heard("48A4100000000000001")["road_sign"])
        assertEquals("behind a speed sign", "no overtaking", heard("48A0100000042000001")["road_sign"])
        assertEquals("none", heard("48A0100000000000001")["road_sign"])
        assertEquals("unknown", heard("48AC800000000000001")["road_sign"])
    }

    @Test fun `lanes, warnings, and the car ahead`() {
        // 0b00_01_10_00: left solid, right faded. 0b01 in the second byte: a warning.
        assertEquals(mapOf("lane_left" to "solid", "lane_right" to "faded", "lane_departure" to "warning"), heard("4121801000000000000"))
        assertEquals("on", heard("4111020000000100080")["collision_warning"])
        assertEquals("off", heard("4110020000000100080")["collision_warning"])
        // 40.00 m is 800 steps in 13 bits, and −2 m/s is −80 in 12: 0x1900, 0xFB0.
        val lead = heard("2E61900FB0000000000")
        assertEquals(40.0, lead["lead_m"] as Double, 1e-9)
        assertEquals(-7.2, lead["lead_kmh"] as Double, 1e-9)
        assertNull("nobody ahead", heard("2E6FFF800000000000")["lead_m"])
    }

    @Test fun `only whole frames, and the last one wins`() {
        val lines = listOf(HeardLine(0, rsa1(1, 50), true), HeardLine(1, rsa1(1, 70), true), HeardLine(2, rsa1(1, 90), false))
        assertEquals(70.0, Broadcasts.readings(lines).first { it.key == "speed_limit_kmh" }.num)
        assertEquals(emptyMap<String, Any>(), heard("48901", "STOPPED", "6200000000000200000"))
    }

    private class Drive(val signsAt: List<Long>, val speedEveryMs: Double, val rpmEveryMs: Double, val filters: List<String>, val isOff: Boolean)

    /** On a copy of David's adapter, with a sign frame once a second, as openpilot sends it. */
    private fun drive(isMoving: Boolean): Drive {
        val clock = FakeClock()
        val signsAt = mutableListOf<Long>()
        val end = clock.mono() + 1_800_000
        // One listen is 400 ms of the car's time, and the frame falls into it or not.
        fun broadcasts() = listOf("6200000000000200000") + if (clock.mono() / 1_000 != (clock.mono() - 400) / 1_000) listOf(rsa1(1, 70), "48A0000000000000001") else emptyList()
        val elm = FakeElm(
            clock, { _, command -> if (command.startsWith("01")) "%02X".format(0x41) + command.drop(2) + "32323232".take(if (command == "010C") 4 else 2) else null },
            ::broadcasts, davids = DavidsAdapter(Random(1)),
        )
        val session = ElmSession(elm.input, elm.output, timeouts = ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), sleep = clock::sleep)
        val capture = Capture(
            CaptureLog(File(folder.root, "$isMoving.jsonl")) {}, clock, { true }, {}, listenMs = 5, isMoving = { isMoving },
            onReadings = { _, readings -> if (readings.any { it.key == "speed_limit_kmh" }) signsAt += clock.mono() },
        )
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) {}
            override fun answered(ts: Long) {}
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {}
            override fun log(line: String) {}
        }
        try {
            session.initialize()
            Poller(session, realCatalog, clock, events, capture, listenMs = 5).run({ clock.mono() >= end }, { false })
        } finally {
            session.close()
            elm.disconnect()
        }
        fun every(command: String) = elm.sent.indices.filter { elm.sent[it].second == command }.map { elm.sentAt[it] }
            .zipWithNext { a, b -> b - a }.filter { it > 300 }.average()
        return Drive(signsAt, every("010D"), every("010C"), elm.sent.map { it.second }.filter { it.startsWith("ATCF") && it.length == 7 }, capture.isOff)
    }

    @Test fun `on the way, signs are heard about every ten seconds, and nothing gets slower`() {
        val moving = drive(isMoving = true)
        val standing = drive(isMoving = false)
        val gaps = moving.signsAt.zipWithNext { a, b -> b - a }
        println("Signs every ${gaps.average().toInt()} ms, at most ${gaps.max()}. Speed ${moving.speedEveryMs.toInt()} (standing ${standing.speedEveryMs.toInt()}), rpm ${moving.rpmEveryMs.toInt()} (${standing.rpmEveryMs.toInt()}) ms")
        println("Listens: ${moving.filters.size} moving, ${standing.filters.size} standing")
        assertFalse(moving.isOff || standing.isOff)
        assertTrue("${gaps.average()}", gaps.average() < 13_000)
        // Which listen hears one is chance, so the longest gap of an hour says little.
        assertTrue("hardly ever gone for a minute: ${gaps.max()}", gaps.count { it >= 60_000 } <= 1 && gaps.max() < 90_000)
        assertTrue(moving.speedEveryMs <= standing.speedEveryMs * 1.01 && moving.rpmEveryMs <= standing.rpmEveryMs * 1.01)
        assertTrue("no more listens", moving.filters.size <= standing.filters.size * 1.02)
        assertTrue("the doors still get a turn, every two minutes", moving.filters.count { it == "ATCF600" } >= 15)
        assertTrue("signs only on the way", standing.signsAt.size <= 5)
    }
}
