package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

/** Drives with an adapter that stops hearing the car now and then, as David's did on 2026-12-29. */
@RunWith(RobolectricTestRunner::class)
class StickingTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private var tuner = Tuner(log = { log += it })
    private val arrived = mutableListOf<Triple<Long, String, Double?>>()

    /** As measured that day: a name asked for, or no header ahead, and it's likely. */
    private val measured = { manner: Manner -> if (manner.afterAti) 0.76 else if (!manner.setsHeader) 0.45 else 0.1 }

    /** The car's speed is a counter, so a reading shows when it's from. */
    private fun kmh(at: Long) = if (stands) 0 else (at / 1_000 % 200 + 1).toInt()
    private var stands = false
    private var isOff = false
    private var elm: FakeElm? = null

    private fun car(ecu: String, command: String): String? {
        if (isOff) return null
        val tick = clock.mono() / 1_000
        return when ("$ecu $command") {
            "7E0 010D" -> "410D%02X".format(kmh(clock.wall()))
            "7E0 010C" -> "410C%04X".format(4_000 + tick % 50)
            "7E2 218A" -> "618A%04X808C".format(0x8000 + tick % 200)
            "7E0 0105" -> "41055A"
            "7E0 2128" -> "612805CCDB"
            "7E2 2192" -> "6192" + "50000350800608" + "00".repeat(8)
            "7E0 03", "7E2 03", "7E0 07", "7E2 07" -> "%02X00".format(command.toInt(16) + 0x40)
            else -> if (ecu.startsWith("7E") && command.startsWith("01")) "41${command.drop(2)}11223344".take(8) else null
        }
    }

    private var session: ElmSession? = null

    private fun session(seed: Int, sticking: Sticking, setups: (String) -> String? = { null }): ElmSession {
        val elm = FakeElm(clock, ::car, davids = DavidsAdapter(Random(seed), sticking), setups = setups).also { this.elm = it }
        return ElmSession(
            elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 1_000, resyncMs = 1_000, strayMs = 30),
            realCatalog.subAddresses, realCatalog.plain, sleep = clock::sleep,
        )
    }

    /** Returns how many speeds arrived. */
    private fun drive(seconds: Long, seed: Int, odds: (Manner) -> Double, cures: (String) -> Boolean = { false }, look: () -> Unit = {}): Int {
        arrived.clear()
        log.clear()
        val end = clock.mono() + seconds * 1_000
        val sticking = Sticking(Random(seed), odds, cures)
        val session = session(seed, sticking).also { this.session = it }
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) { live += isLive }
            override fun answered(ts: Long) {}
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { for (r in readings) arrived += Triple(ts, r.key, r.num) }
            override fun airFlow(isAsked: Boolean) {}
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            Poller(session, realCatalog, clock, events, null, candidates, tuner, listenMs = 5).run({ look(); clock.mono() >= end }, { true })
        } finally {
            session.close()
            elm!!.disconnect()
        }
        return arrived.count { it.second == "speed_kmh" }.also { println("seed $seed: ${arrived.size} readings, $it speeds, deaf ${sticking.times} times, with ${tuner.talk.name}") }
    }

    /** Those that aren't part of the setup of version 0.2. */
    private fun searches() = elm!!.sent.map { it.second }.let { sent -> sent.indices.filter { sent[it] == "ATSP0" && sent[it - 1] != "ATCAF1" } }

    private val live = mutableListOf<Boolean>()
    private var candidates = Candidates()

    /**
     * Version 0.11.0 got 35 speeds here, and 64 readings of any kind on the real road that day. Version 0.2 got 312 speeds in 16 minutes, which is
     * 214 in eleven.
     */
    @Test fun `eleven minutes with a bad adapter bring a reading most seconds, each with its own time`() {
        // How long it stays deaf at once is luck, so this is about how often it goes well.
        var speeds = 0
        var short = 0
        var unbroken = 0
        var blameless = 0
        for (seed in 1..SEEDS) {
            tuner = Tuner(log = { log += it })
            candidates = Candidates()
            live.clear()
            speeds += drive(660, seed, measured)
            // Whatever the luck, no reading is wrong or out of order.
            for ((ts, key, num) in arrived) if (key == "speed_kmh") {
                assertTrue("$num at $ts", (0..2).any { kmh(ts - it * 250) == num!!.toInt() } || kmh(ts + 250) == num!!.toInt() || kmh(ts + 1_000) == num.toInt())
            }
            val times = arrived.filter { it.second == "speed_kmh" }.map { it.first }
            assertEquals("never back in time", times.sorted(), times)
            if (realCatalog.requests.none { it.isCandidate && candidates.of(it).disturbed > 0 }) blameless++
            if (times.zipWithNext { a, b -> b - a }.max() < 17_000) short++ // Two searches, as in version 0.2.
            if (live == listOf(false, true)) unbroken++
        }
        println("RATE sticking: ${speeds / SEEDS} speeds, $short without a long gap, $unbroken unbroken, $blameless without blame, of $SEEDS")
        // The limits are what 0.12.0 got in 40 drives, less some luck: 410 speeds, and 17 and 29 of 40. For the drives without a long gap it's 60 of 160, up from 52.
        // It's 640 drives, since 160 still leave that to luck: 0.14.0 got 58 of the first 160, and 249 of all 640. 0.13.0 got 78 of 160.
        assertTrue("${speeds / SEEDS} speeds, $short, $unbroken, $blameless", speeds / SEEDS >= 410 && short >= 4 * 60 && unbroken >= 16 * 17 && blameless >= 16 * 29)
    }

    /** What makes it deaf and what helps are guesses, so whichever is true, the app has to find a way. */
    @Test fun `whatever the reason is, the app finds out how to get along`() {
        val reasons = mapOf<String, (Manner) -> Double>(
            "a header that stays" to { if (it.setsHeader) 0.02 else 0.5 },
            "too little rest" to { if (it.gapMs < 15) 0.4 else 0.02 },
            "its own timing" to { if (it.fixedTiming) 0.02 else 0.4 },
            "spaces" to { if (it.spaces) 0.3 else 0.02 },
            "nothing at all" to { 0.0 },
        )
        val cures = mapOf<String, (String) -> Boolean>(
            "nothing" to { false }, "a filter" to { it.startsWith("ATCRA") || it == "ATAR" }, "a protocol" to { it == "ATSP6" }, "closing" to { it == "ATPC" },
        )
        for ((why, odds) in reasons) for ((what, cure) in cures) {
            tuner = Tuner(log = { log += it })
            candidates = Candidates()
            val first = drive(420, 1, odds, cure)
            // The next drives know it already. On average over six, since one leaves a lot to luck. With an adapter that hates spaces, 0.13.0 got 144, 158, 154, and 132 here,
            // and 0.14.0 got 149, 158, 156, and 138. The limit for one drive was 150, so it was a coin toss.
            val second = (2..7).map { drive(300, it, odds, cure) }.average().toInt()
            println("$why, $what helps: $first, then $second")
            // Version 0.2 got 136 in seven minutes, and this one still has to try them all.
            assertTrue("$why, $what helps: $first, then $second. $log", first > 136 && second > if (why == "spaces") 125 else 230)
        }
    }

    @Test fun `a silent candidate counts as silent only when the adapter wasn't deaf`() {
        var silent = 0
        var tries = 0
        // Which ones it hits is chance, so one drive says little.
        for (seed in 1..6) {
            candidates = Candidates()
            tuner = Tuner()
            drive(900, seed, measured)
            // The car answers all of service 01 from 7E0, so none of those may look silent.
            val trials = realCatalog.requests.filter { it.isCandidate && "$it".startsWith("7E0 01") }.map { candidates.of(it) }
            silent += trials.sumOf { it.silent }
            tries += trials.sumOf { it.tries }
            assertTrue(realCatalog.requests.any { it.isCandidate && candidates.of(it).silent > 0 })
        }
        println("$silent of $tries look silent")
        assertTrue("$silent of $tries", silent * 40 <= tries)
    }

    @Test fun `with the car off for long, a search for the protocol comes now and then, and the usual one is back after it`() {
        val start = clock.mono()
        isOff = true
        drive(1_000, 1, { 0.0 }) { isOff = clock.mono() - start < 900_000 }
        val sent = elm!!.sent.map { it.second }
        val searches = searches()
        println("${searches.size} searches")
        assertTrue(searches.size in 2..5)
        assertTrue(searches.all { sent.subList(it, it + 4) == listOf("ATSP0", "ATSH7E0", "010D", "ATSP6") })
        assertTrue("it noticed that the car is on", arrived.isNotEmpty())
    }

    private val table = mutableListOf<String>()
    private fun lab(session: ElmSession, saysParked: Boolean = true) = Lab(session, tuner, clock) { table += it }.run(saysParked)

    @Test fun `parked is what the speed said three seconds ago, and nothing older`() {
        stands = true
        tuner = Tuner()
        candidates = Candidates()
        var checked = 0
        val start = clock.mono()
        drive(140, 1, { 0.0 }) {
            val second = (clock.mono() - start) / 1_000
            if (second in 80..100 && checked == 0 && session!!.isParked()) {
                checked = 1
                // While someone else has the adapter, as the lab does.
                clock.pass(3_500)
                assertTrue("it may drive by now", !session!!.isParked())
            }
            if (second >= 110) isOff = true // Deaf to the speed.
            if (second >= 113) assertTrue(!session!!.isParked())
        }
        assertEquals(1, checked)
    }

    @Test fun `a question to the airbag computer that waited for the lab stays home when the car set off`() {
        stands = true
        tuner = Tuner()
        candidates = Candidates()
        val start = clock.mono()
        var thrown: Throwable? = null
        drive(200, 1, { 0.0 }) {
            if (thrown == null && clock.mono() - start > 90_000 && session!!.isParked()) {
                val asking = session!!.exclusively {
                    kotlin.concurrent.thread { thrown = runCatching { session!!.requestFiltered("780", "21F0") }.exceptionOrNull() ?: Error("it went out") }.also {
                        while (it.state != Thread.State.WAITING) Thread.sleep(1)
                        clock.pass(35_000)
                        stands = false
                    }
                }
                asking.join()
            }
        }
        assertTrue("$thrown", thrown is com.veszelovszki.car.elm.CommandRefused)
        assertTrue("780" to "21F0" !in elm!!.sent)
    }

    @Test fun `the lab needs a parked car, or someone's word for it while no speed came through`() {
        stands = true
        tuner = Tuner()
        val session = session(1, Sticking(Random(1), { 0.0 }, { false }))
        session.initialize()
        assertEquals(Lab.NOT_PARKED, lab(session, saysParked = false))
        while (!session.hasHeardSpeed) session.request("7E0", "010D") // Now and then it loses one.
        assertEquals("the app has a speed, so it can tell by itself", Lab.NOT_PARKED, lab(session, saysParked = true))
        session.isParked = { true }
        assertNull(lab(session, saysParked = false))
        session.close()
        elm!!.disconnect()
    }

    @Test fun `a late speed stops the lab too, whoever asked for it`() {
        stands = true
        tuner = Tuner()
        var isFirst = true
        val session = session(1, Sticking(Random(1), { 0.0 }, { false }), setups = {
            // Two speeds to one question: nobody can tell whose they are.
            if (it == "010C" && isFirst) "7E803410D05\r7E803410D06\r7E804410C1234".also { isFirst = false } else null
        })
        session.initialize()
        assertEquals("the car moves, so that's it for now", lab(session))
        assertEquals(emptyList<String>(), table)
        session.close()
        elm!!.disconnect()
    }

    @Test fun `the lab needs less than two minutes to find the best way`() {
        stands = true
        tuner = Tuner()
        val session = session(1, Sticking(Random(1), { if (it.fixedTiming) 0.02 else 0.4 }, { it == "ATPC" }))
        session.initialize()
        val start = clock.mono()
        assertNull(lab(session))
        println(table.joinToString("\n"))
        assertTrue("${clock.mono() - start}", clock.mono() - start < 115_000)
        assertEquals("32", tuner.talk.waits)
        assertEquals(tuner.talk, session.talk)
        assertTrue("late ones are told", table.all { "late" in it || "deaf" in it || "Chosen" in it })
        assertEquals("one for each, a headline, and the choice", Tuner.TALKS.size + com.veszelovszki.car.elm.Cure.entries.size + 2, table.size)
        assertTrue(elm!!.sent.map { it.second }.filter { !it.startsWith("AT") }.toSet() == setOf("010D", "010C", "218A", "0104"))
        session.close()
        elm!!.disconnect()
    }

    @Test fun `the lab starts with version 0_2, byte for byte, and each way after a reset`() {
        stands = true
        tuner = Tuner()
        val session = session(1, Sticking(Random(1), { 0.0 }, { false }))
        session.initialize()
        val before = elm!!.sent.size
        assertNull(lab(session))
        val sent = elm!!.sent.drop(before).map { it.second }
        val setup = listOf("ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0")
        assertEquals(setup + listOf("ATSH7E0", "010D", "ATSH7E0", "010C", "ATSH7E0", "010D"), sent.take(setup.size + 6))
        val second = sent.drop(1).indexOf("ATZ") + 1
        assertTrue("nothing else in all of it", sent.take(second).all { it in setup + listOf("ATSH7E0", "010D", "010C") })
        assertTrue("no spaces", elm!!.typed.drop(before).take(second).none { it.startsWith(" ") })
        assertEquals("one for each, and three for the cures, and the last word", Tuner.TALKS.size + 4, sent.count { it == "ATZ" })
        session.close()
        elm!!.disconnect()
    }

    @Test fun `the lab copes with an adapter that answers nothing, and decides nothing then`() {
        stands = true
        isOff = true
        tuner = Tuner()
        val session = session(1, Sticking(Random(1), { 1.0 }, { false }))
        session.initialize()
        val start = clock.mono()
        assertEquals("the car answered nothing in time, so nothing is decided", lab(session))
        println(table.joinToString("\n"))
        assertTrue("${clock.mono() - start}", clock.mono() - start < 115_000)
        assertTrue(table.first(), "UNABLE TO CONNECT" in table.first())
        assertEquals(Tuner.TALKS.first(), tuner.talk)
        // It works again after the first few questions got nothing.
        table.clear()
        isOff = false
        assertNull(lab(session))
        assertTrue(session.hasHeardSpeed)
        session.close()
        elm!!.disconnect()
    }

    @Test fun `talking like version 0_2 leaves out what needs more than a header`() {
        // One drive is luck: over 80 of them, 0.15.0 and 0.16.0 both got 225 on average, with about ten under 200.
        val speeds = (12 downTo 1).map { seed ->
            tuner = Tuner("""{"talk": "everything as in version 0.2", "rate": 5}""")
            candidates = Candidates()
            drive(300, seed, { 0.03 })
        }
        assertTrue("$speeds", speeds.average() > 210)
        val sent = elm!!.sent.map { it.second }
        assertEquals(setOf("ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0", "ATSH7E0", "ATSH7E2"), sent.drop(8).filter { it.startsWith("AT") }.toSet())
        assertTrue(elm!!.typed.drop(8).none { it.startsWith(" ") })
        assertTrue(sent.containsAll(listOf("010D", "010C", "03")) && "0104" !in sent && "218A" !in sent)
    }

    @Test fun `the lab stops as soon as the car moves`() {
        tuner = Tuner()
        val session = session(1, Sticking(Random(1), { 0.0 }, { false }))
        session.initialize()
        assertEquals("the car moves, so that's it for now", lab(session))
        assertEquals(emptyList<String>(), table)
        assertEquals("one question was enough", 1, elm!!.sent.count { !it.second.startsWith("AT") })
        session.close()
        elm!!.disconnect()
    }

    private companion object {
        const val SEEDS = 640
    }
}
