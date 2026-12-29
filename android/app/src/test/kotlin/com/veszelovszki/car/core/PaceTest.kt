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

/**
 * How often everything in the real catalog gets its turn, on David's adapter, with the capture running as in the car. The private
 * catalog counts too, and without it as many made-up requests.
 */
@RunWith(RobolectricTestRunner::class)
class PaceTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val log = mutableListOf<String>()
    private val live = mutableListOf<Boolean>()
    private val candidates = Candidates(log = { log += it })
    private val catalog = Catalog.parse(File("../../catalog/signals.json").readText(), privateCatalog ?: madeUp())
    private val untried = catalog.requests.filter { it.isCandidate && !it.onlyStandingStill }
    private val answers = catalog.requests.associateBy({ it.name() }, { it })
    private lateinit var elm: FakeElm
    private lateinit var store: Store

    /** When each request went out in the last drive. */
    private var asked = emptyMap<String, List<Long>>()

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
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), catalog.subAddresses)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) { live += isLive }
            override fun answered(ts: Long) = store.answered(ts)
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { store.record(ts, readings) }
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            Poller(session, catalog, clock, events, capture, candidates, listenMs = 5).run({ look(); clock.mono() >= end }, { false })
        } finally {
            session.close()
            elm.disconnect()
            asked = elm.asked.zip(elm.sentAt).groupBy({ it.first }, { it.second })
        }
    }

    private fun open(name: String) { store = Store.open(File(folder.root, name)) { log += it } }

    /** When each request went out, without the second try right after a false `NO DATA`. */
    private fun times(request: String): List<Long> = asked[request].orEmpty().let { all ->
        all.filterIndexed { i, at -> i == 0 || at - all[i - 1] > 300 }
    }

    private fun gaps(request: String) = times(request).zipWithNext { a, b -> b - a }.sorted()

    private fun proveAll(except: Set<String> = emptySet()) {
        for (request in untried) if (request.name() !in except) candidates.record(request, Outcome.ANSWERED, false, "", clock.wall())
    }

    /** Those behind 750 take twelve commands, so they wait for a slot of their own. */
    private val Request.isLong get() = (ask as Ask.Query).subAddress != null

    /** The usual time between two turns of these, in seconds. */
    private fun usualWait(tier: Tier, isLong: Boolean): Long {
        val waits = untried.filter { it.tier == tier && it.isLong == isLong && it.name() !in silent }.map { gaps(it.name()) }
        val median = waits.flatten().sorted().median() / 1_000
        println("$tier${if (isLong) " behind 750" else ""}: ${waits.size} requests, a turn every $median s, longest ${waits.maxOf { it.lastOrNull() ?: 0 } / 1_000} s")
        return median
    }

    private fun List<Long>.median() = getOrElse(size / 2) { Long.MAX_VALUE }

    @Test fun `every candidate gets a first try in 45 minutes of driving, the medium ones in the first three`() {
        open("first.db")
        silent = untried.filterIndexed { i, _ -> i % 3 == 0 }.map { it.name() }.toSet()
        var allMs = 0L
        var mediumMs = 0L
        val start = clock.mono()
        drive(3_600) {
            if (mediumMs == 0L && untried.all { it.tier != Tier.medium || candidates.of(it).tries > 0 }) mediumMs = clock.mono() - start
            if (allMs == 0L && untried.all { candidates.of(it).tries > 0 }) allMs = clock.mono() - start
        }
        println("A first try of all ${untried.size} takes ${allMs / 1_000} s, of the medium ones ${mediumMs / 1_000} s")
        assertTrue("$allMs ms", allMs in 1..2_700_000)
        assertTrue("$mediumMs ms", mediumMs in 1..180_000)
        assertTrue("in motion too", untried.any { candidates.of(it).answeredMoving > 0 })
        assertTrue("${gaps("7E0 010C").average()}", gaps("7E0 010C").average() <= 1_300)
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
        val late = mutableListOf<String>()
        for ((request, atMost) in mapOf("7E0 010D" to 1_095, "7E0 010C" to 1_300, "7E2 218A" to 1_300, "7E0 0105" to 11_500, "7E0 0142" to 62_500)) {
            val average = gaps(request).average()
            println("$request: every ${average.toInt()} ms")
            if (average > atMost) late += "$request every $average ms"
        }
        // The first seconds ask for everything at once.
        assertTrue("${gaps("7E0 010D")}", gaps("7E0 010D").last() < 1_800)
        // Every candidate answers here, and the car won't answer all. Those behind 750 that are `once` don't get a second turn in an hour.
        for ((tier, isLong, atMostS) in listOf(
            Triple(Tier.medium, false, 65), Triple(Tier.medium, true, 95), Triple(Tier.slow, false, 650), Triple(Tier.once, false, 2_900),
        )) usualWait(tier, isLong).let { if (it > atMostS) late += "$tier, behind 750: $isLong, every $it s" }
        assertEquals(emptyList<String>(), late)
        println("${rows.size} rows, ${rows.sumOf { it.toJson().length + 1L } / 1_000} kB of JSON, ${rows.count { it.key.startsWith("raw_") }} raw")
        assertTrue("the server takes no longer text", rows.maxOf { it.text?.length ?: 0 } < 1_000)
        store.close()
    }

    @Test fun `a drive asks the medium ones again within three minutes, and everything within 80`() {
        proveAll()
        open("short.db")
        val start = clock.mono()
        drive(7_200)
        fun lastFirst(which: (Request) -> Boolean) = untried.filter(which).maxOf { (times(it.name()).firstOrNull() ?: Long.MAX_VALUE) - start } / 1_000
        val medium = lastFirst { it.tier == Tier.medium }
        val short = lastFirst { !it.isLong }
        val all = lastFirst { true }
        println("Asked again after $medium s (medium), $short s (not behind 750), $all s (all)")
        println("rpm ${gaps("7E0 010C").average()}")
        assertTrue(medium <= 180 && short <= 2_700 && all <= 4_800)
        store.close()
    }

    @Test fun `silent candidates don't slow down the proven ones or the everyday ones`() {
        silent = untried.filterIndexed { i, _ -> i % 2 == 0 }.map { it.name() }.toSet()
        proveAll(except = silent)
        open("silent.db")
        drive(1_800)
        assertEquals("$log", listOf(false, true), live)
        assertTrue("${gaps("7E0 010D").average()}", gaps("7E0 010D").average() <= 1_095)
        assertTrue("${gaps("7E0 010C").average()}", gaps("7E0 010C").average() <= 1_320)
        assertTrue(usualWait(Tier.medium, isLong = false) <= 45)
        store.close()
    }

    @Test fun `one that hangs the adapter costs the others nothing`() {
        proveAll()
        open("trouble.db")
        val culprit = untried.first { it.name() == "7E0 2145" }
        trouble = { if (it == "2145") Trouble.SILENT else null }
        drive(900)
        assertEquals(1, times("7E0 2145").size)
        assertEquals(1, candidates.of(culprit).disturbed)
        // That ended the connection. The next one goes on without it.
        drive(900)
        assertEquals("rests for the day", 0, times("7E0 2145").size)
        assertEquals("$log", listOf(false, true, false, true), live)
        assertTrue("${gaps("7E0 010D").average()}", gaps("7E0 010D").average() <= 1_100)
        assertTrue(times("7E0 06A2").isNotEmpty())
        store.close()
    }

    @Test fun `the airbag computer is asked only after a minute of standing still`() {
        open("airbags.db")
        val start = clock.mono()
        fun second() = (clock.mono() - start) / 1_000
        // A long red light, then a stop.
        stands = { second() in 60 until 110 || second() in 200 until 400 }
        drive(600)
        val asked = times("780 2104").map { (it - start) / 1_000 }
        println("780 2104 after $asked s")
        assertTrue("$asked", asked.all { it in 260..401 })
        assertTrue("soon, though nearly everything else is still untried: $asked", asked.first() <= 270)
        assertTrue("often enough to try the belts: $asked", asked.size >= 8)
        store.close()
    }

    private companion object {
        /** About 400, some of each kind: behind 750 (twelve commands), with a filter (four), and without. */
        fun madeUp(): String {
            fun some(count: Int, header: String, tier: Tier, from: Int) = List(count) {
                val command = "22F%03X".format(from + it)
                """{"header": $header, "command": "$command", "tier": "$tier", "status": "candidate", "source": "made up",
                    "signals": [{"key": "raw_made_up_${command.lowercase()}", "name": "Made up", "raw": true}]}"""
            }
            val behind750 = """"750", "sub_address": "2A""""
            val requests = some(12, behind750, Tier.medium, 0) + some(80, behind750, Tier.once, 0x100) +
                some(10, """"7E3"""", Tier.slow, 0x200) + some(60, """"7E3"""", Tier.once, 0x300) + some(240, """"7D5"""", Tier.once, 0x400)
            return """{"version": 1, "requests": [${requests.joinToString()}]}"""
        }

        val STANDARD_LENGTH = Regex("\"(01[0-9A-F]{2})\": (\\d)").findAll(File("../../catalog/validate/catalog.go").readText())
            .associate { it.groupValues[1] to it.groupValues[2].toInt() }
    }
}
