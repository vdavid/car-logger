package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

/** An adapter that nobody knows yet, and what measuring the voltage does to it. */
@RunWith(RobolectricTestRunner::class)
class AdapterVoltageTest {
    private val clock = FakeClock()
    private val catalog = Catalog.parse(File("../../catalog/signals.json").readText())
    private val log = mutableListOf<String>()
    private var saved: String? = null
    private var isOn = true
    private var volts = "14.6V"

    /** It hears nothing any more after `ATRV`, until a reset. */
    private var goesQuiet = false

    /** The connection ends in the middle of the answer to `ATRV`. */
    private var drops = false
    /** It never comes back from `ATRV`, but for the one before the first question. */
    private var hangs = false
    private val measured = mutableListOf<Double>()
    private val speeds = mutableListOf<Long>()
    private lateinit var elm: FakeElm

    private fun connect(seconds: Long, look: (Long) -> Unit = {}): Poller.End {
        var isQuiet = false
        speeds.clear()
        measured.clear()
        val start = clock.mono()
        elm = FakeElm(clock, { _, command -> if (isOn) mapOf("010D" to "410D00", "010C" to "410C0000")[command] else null }, setups = { command ->
            if (command == "ATZ") isQuiet = false
            when {
                command == "ATRV" && drops -> "1".also { elm.disconnect() }
                command == "ATRV" -> volts.also { isQuiet = goesQuiet }
                isQuiet && !command.startsWith("AT") -> "NO DATA"
                else -> null
            }
        }, trouble = { if (it == "ATRV" && hangs && asked("ATRV") > 1) Trouble.SILENT else null })
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), sleep = clock::sleep)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) {}
            override fun answered(ts: Long) {}
            override fun adapterVolts(ts: Long, volts: Double, isFirst: Boolean) { measured += volts }
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { if (readings.any { it.key == "speed_kmh" }) speeds += clock.mono() - start }
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            // As in the app: what the last connection learned comes from the disk.
            return Poller(session, catalog, clock, events, voltage = AdapterVoltage(saved, { log += it }) { saved = it })
                .run({ look(clock.mono() - start); clock.mono() - start >= seconds * 1_000 }, { true })
        } finally {
            session.close()
            elm.disconnect()
        }
    }

    private fun asked(command: String) = elm.sent.count { it.second == command }

    @Test fun `one that takes it well is asked at every start, with no reset`() {
        for (i in 1..2) {
            connect(30)
            assertEquals("fine", saved)
            assertEquals(1, asked("ATRV"))
            assertEquals(1, asked("ATZ"))
            assertTrue("${speeds.first()}", speeds.first() < 2_000)
        }
    }

    @Test fun `one that hangs on it while the car is on gets three tries, over all connections`() {
        hangs = true
        var hung = 0
        for (i in 1..5) {
            connect(150)
            hung += maxOf(0, asked("ATRV") - 1)
        }
        assertEquals(3, hung)
        assertEquals("bad", saved)
        connect(150)
        assertEquals("not at the start either", 0, asked("ATRV"))
    }

    @Test fun `a lost connection over it counts too, and enough good ones clear that`() {
        fun known() = AdapterVoltage(saved, { log += it }) { saved = it }
        saved = "fine"
        known().lost()
        known().lost()
        assertTrue(known().isProven)
        known().run { repeat(20) { returned(0) } }
        assertEquals("fine", saved)
        repeat(2) { known().lost() }
        assertTrue(known().isProven)
        known().lost()
        assertFalse(known().mayAsk)
    }

    @Test fun `one that goes quiet after it is back within seconds, and never asked again`() {
        goesQuiet = true
        connect(60)
        assertEquals("bad", saved)
        assertEquals(1, asked("ATRV"))
        assertEquals("one to get it back", 2, asked("ATZ"))
        assertTrue("${speeds.first()}", speeds.first() < 5_000)
        assertTrue("${speeds.size}", speeds.size > 45)
        connect(60)
        assertEquals(0, asked("ATRV"))
        assertEquals(1, asked("ATZ"))
        // The same when the car sleeps, where it would tell whether the car is on.
        isOn = false
        connect(120)
        assertEquals(0, asked("ATRV"))
        assertTrue(measured.isEmpty())
    }

    @Test fun `one that goes quiet while the car is off hears it soon after it's switched on`() {
        goesQuiet = true
        isOn = false
        volts = "12.6V"
        connect(300) { if (it >= 200_000) isOn = true }
        assertTrue("$speeds", speeds.isNotEmpty() && speeds.first() < 200_000 + 95_000)
        assertTrue("${speeds.zipWithNext { a, b -> b - a }.max()}", speeds.zipWithNext { a, b -> b - a }.max() < 3_000)
        assertTrue("resets ${asked("ATZ")}", asked("ATZ") <= 1 + 5)
    }

    @Test fun `a car that's off gets no blame on the adapter, and a good one is proved by the next drive`() {
        isOn = false
        volts = "12.6V"
        connect(180)
        assertNull(saved)
        assertTrue("$measured", measured.isNotEmpty() && measured.all { it == 12.6 })
        isOn = true
        connect(30)
        assertEquals("fine", saved)
        isOn = false
        connect(300)
        assertEquals("a known one needs no resets", 1, asked("ATZ"))
    }

    @Test fun `one that drops the connection over it works from the next one on`() {
        drops = true
        assertEquals(Poller.End.ADAPTER_GONE, connect(30))
        assertEquals("bad", saved)
        assertTrue(speeds.isEmpty())
        connect(30)
        assertEquals(0, asked("ATRV"))
        assertTrue("${speeds.size}", speeds.size > 20)
    }

    @Test fun `a crash in the middle of it counts, and another adapter starts over`() {
        val voltage = AdapterVoltage(saved, { log += it }) { saved = it }
        voltage.asking()
        assertFalse(AdapterVoltage(saved).mayAsk)
        voltage.returned(5)
        assertTrue(AdapterVoltage(saved).mayAsk)
        voltage.lost()
        assertFalse(AdapterVoltage(saved).mayAsk)
        voltage.startOver()
        assertTrue(voltage.mayAsk && AdapterVoltage(saved).mayAsk)
    }

    @Test fun `a voltage without its first character is none`() {
        for ((said, want) in listOf("2.8V" to null, "4.6V" to null, "0.0V" to null, "7.9V" to null, "18.2V" to null, "8.4V" to 8.4, "12.8V" to 12.8, "16.1V" to 16.1)) {
            saved = "fine"
            isOn = false
            volts = said
            connect(5)
            assertEquals(said, listOfNotNull(want), measured.distinct())
        }
    }
}
