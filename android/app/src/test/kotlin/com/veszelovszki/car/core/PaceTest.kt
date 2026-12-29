package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

/** How often everything in the real catalog gets its turn, on David's adapter, with the capture running as in the car. */
@RunWith(RobolectricTestRunner::class)
class PaceTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val live = mutableListOf<Boolean>()
    private val candidates = Candidates(log = { log += it })
    private val untried = realCatalog.requests.filter { it.isCandidate && !it.onlyStandingStill }
    private val answers = realCatalog.requests.associateBy({ it.name() }, { it })
    private lateinit var elm: FakeElm
    private lateinit var store: Store

    /** The car keeps quiet about these. */
    private var silent = emptySet<String>()
    private var trouble: (String) -> Trouble? = { null }
    private var stands: () -> Boolean = { false }

    private fun Request.name() = "$this"

    /** Every request gets an answer of a likely length. What gets asked often also changes every time. */
    private fun car(ecu: String, command: String): String? {
        val request = answers["$ecu $command"] ?: return "%02X00".format(command.toInt(16) + 0x40) // Fault codes: none.
        if ("$ecu $command" in silent) return null
        val echo = "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2)
        val moves = request.tier != Tier.once
        val tick = clock.wall() / 100
        return echo + when {
            command == "010D" -> if (stands()) "00" else "%02X".format(tick / 10 % 99 + 1)
            command == "2128" -> "05CCDB"
            command.startsWith("01") -> "%08X".format(if (moves) (tick * 0x01010101) and 0x3FFFFFFF else 0x10101010).take(2 * STANDARD_LENGTH.getOrDefault(command, 4))
            command.startsWith("06") -> "0B2400000000FFFF" + command.drop(2) + "0C2400010000FFFF"
            else -> (0 until 24).joinToString("") { "%02X".format(if (moves && it % 3 == 0) (tick + it) and 0x7F else 0x20 + it) }
        }
    }

    private fun drive(seconds: Long, look: () -> Unit = {}) {
        val end = clock.mono() + seconds * 1_000
        val captures = CaptureLog(File(folder.root, "captures.jsonl")) { log += it }
        val capture = Capture(captures, clock, { true }, { log += it }, listenMs = 5)
        elm = FakeElm(clock, ::car, { listOf("6200000000000200000") }, trouble = { trouble(it) }, davids = DavidsAdapter(Random(1)))
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), realCatalog.subAddresses)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) { live += isLive }
            override fun answered(ts: Long) = store.answered(ts)
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { store.record(ts, readings) }
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            Poller(session, realCatalog, clock, events, capture, candidates, listenMs = 5).run({ look(); clock.mono() >= end }, { false })
        } finally {
            session.close()
            elm.disconnect()
        }
    }

    private fun open(name: String) { store = Store.open(File(folder.root, name)) { log += it } }

    /** When each request went out, without the second try right after a false `NO DATA`. */
    private fun times(command: String, header: String? = null): List<Long> {
        val all = elm.sent.indices.filter { elm.sent[it].second == command && (header == null || elm.sent[it].first == header) }.map { elm.sentAt[it] }
        return all.filterIndexed { i, at -> i == 0 || at - all[i - 1] > 300 }
    }

    private fun gaps(command: String, header: String? = null) = times(command, header).zipWithNext { a, b -> b - a }.sorted()

    private fun proveAll(except: Set<String> = emptySet()) {
        for (request in untried) if (request.name() !in except) candidates.record(request, Outcome.ANSWERED, false, "", clock.wall())
    }

    /** Per request, how long it waited for its next turn, in seconds. */
    private fun waits(tier: Tier) = untried.filter { it.tier == tier && it.name() !in silent }
        .map { request -> (request.ask as Ask.Query).let { gaps(it.command, it.header) } }

    private fun List<Long>.median() = this[size / 2]

    @Test fun `one long drive gives every candidate a first try`() {
        open("first.db")
        silent = untried.filterIndexed { i, _ -> i % 3 == 0 }.map { it.name() }.toSet()
        var tookMs = 0L
        val start = clock.mono()
        drive(600) { if (tookMs == 0L && untried.all { candidates.of(it).tries > 0 }) tookMs = clock.mono() - start }
        println("A first try of all ${untried.size} takes ${tookMs / 1_000} s")
        assertTrue("$tookMs ms", tookMs in 1..500_000)
        assertTrue("in motion too", untried.any { candidates.of(it).answeredMoving > 0 })
        assertEquals("$log", listOf(false, true), live)
        store.close()
    }

    /**
     * Before proven candidates filled the gaps, 18 of them made 1,296 questions an hour. The speed went out every 1,079 ms, and rpm
     * and current every 1,305 ms, on the same adapter.
     */
    @Test fun `proven candidates fill the gaps, and what's fast stays fast`() {
        proveAll()
        open("proven.db")
        val rows = drive(3_600).let { store.unconfirmed(1_000_000) }
        assertEquals("$log", listOf(false, true), live)
        for ((command, atMost) in mapOf("010D" to 1_095, "010C" to 1_300, "218A" to 1_300, "0105" to 11_000, "0142" to 62_500)) {
            val average = gaps(command).average()
            println("$command: every ${average.toInt()} ms")
            assertTrue("$command every $average ms", average <= atMost)
        }
        // The first seconds ask for everything at once.
        assertTrue("${gaps("010D")}", gaps("010D").last() < 1_800)
        for ((tier, medianS) in mapOf(Tier.medium to 30, Tier.slow to 200, Tier.once to 1_000)) {
            val waits = waits(tier)
            println("$tier: ${waits.size} requests, a turn every ${waits.flatten().sorted().median() / 1_000} s, longest ${waits.maxOf { it.last() } / 1_000} s")
            assertTrue("$tier", waits.flatten().sorted().median() <= medianS * 1_000)
        }
        println("${rows.size} rows, ${rows.sumOf { it.toJson().length + 1L } / 1_000} kB of JSON, ${rows.count { it.key.startsWith("raw_") }} raw")
        assertTrue("the server takes no longer text", rows.maxOf { it.text?.length ?: 0 } < 1_000)
        store.close()
    }

    @Test fun `nine minutes are enough to ask every proven candidate again`() {
        proveAll()
        open("short.db")
        drive(540)
        val missing = untried.filter { request -> (request.ask as Ask.Query).let { times(it.command, it.header).isEmpty() } }
        assertEquals(emptyList<Request>(), missing)
        store.close()
    }

    @Test fun `silent candidates don't slow down the proven ones or the everyday ones`() {
        silent = untried.filterIndexed { i, _ -> i % 2 == 0 }.map { it.name() }.toSet()
        proveAll(except = silent)
        open("silent.db")
        drive(1_800)
        assertEquals("$log", listOf(false, true), live)
        assertTrue("${gaps("010D").average()}", gaps("010D").average() <= 1_095)
        assertTrue("${gaps("010C").average()}", gaps("010C").average() <= 1_320)
        assertTrue("${waits(Tier.medium)}", waits(Tier.medium).flatten().sorted().median() <= 30_000)
        store.close()
    }

    @Test fun `one that hangs the adapter costs the others nothing`() {
        proveAll()
        open("trouble.db")
        val culprit = untried.first { it.name() == "7E0 2145" }
        trouble = { if (it == "2145") Trouble.SILENT else null }
        drive(900)
        assertEquals("rests for the day", 1, times("2145").size)
        assertEquals(1, candidates.of(culprit).disturbed)
        assertEquals("$log", listOf(false, true), live)
        assertTrue("${gaps("010D").average()}", gaps("010D").average() <= 1_100)
        assertTrue(times("06A2").isNotEmpty())
        store.close()
    }

    @Test fun `the airbag computer is asked only after a minute of standing still`() {
        open("airbags.db")
        val start = clock.mono()
        fun second() = (clock.mono() - start) / 1_000
        // A long red light, then a stop.
        stands = { second() in 60 until 110 || second() in 200 until 400 }
        drive(600)
        val asked = times("2104", "780").map { (it - start) / 1_000 }
        println("780 2104 after $asked s")
        assertTrue("$asked", asked.all { it in 260..401 })
        assertTrue("soon, though nearly everything else is still untried: $asked", asked.first() <= 270)
        assertTrue("often enough to try the belts: $asked", asked.size >= 8)
        store.close()
    }

    private companion object {
        val STANDARD_LENGTH = Regex("\"(01[0-9A-F]{2})\": (\\d)").findAll(File("../../catalog/validate/catalog.go").readText())
            .associate { it.groupValues[1] to it.groupValues[2].toInt() }
    }
}
