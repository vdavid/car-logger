package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
    private val gear = catalog.requests.first { request -> request.signals.any { it.split != null } }
    private val split = gear.signals.firstNotNullOf { it.split }
    private val gearKey = gear.signals.first { it.split != null }.key

    /** What an answer has to be for the signal [key] to read as wanted. */
    private fun saying(key: String, isWanted: (String) -> Boolean): String {
        val signal = catalog.requests.flatMap { it.signals }.first { it.key == key }
        val raw = signal.map.entries.first { isWanted(it.value) }.key
        val bytes = (signal.bitOffset + signal.bitLength + 7) / 8
        return "%0${bytes * 2}X".format(raw shl (bytes * 8 - signal.bitOffset - signal.bitLength))
    }

    /** With when they came. */
    private val gears = mutableListOf<Pair<Long, String?>>()
    private lateinit var elm: FakeElm
    private lateinit var session: ElmSession
    private lateinit var store: Store

    /** When each request went out in the last drive. */
    private var asked = emptyMap<String, List<Long>>()

    /** When each value arrived in the last drive, by key. */
    private val arrived = mutableMapOf<String, MutableList<Long>>()
    private var setups: (String) -> String? = { null }

    /** The car keeps quiet about these. */
    private var silent = emptySet<String>()
    private var trouble: (String) -> Trouble? = { null }
    private val airFlow = mutableListOf<Pair<Long, Boolean>>()
    private var stands: () -> Boolean = { false }
    private var adapter: () -> DavidsAdapter = { DavidsAdapter(Random(1)) }
    private var takesPairs = false
    private var broadcasts: () -> List<String> = { listOf("6200000000000200000") }

    private fun Request.name() = "$this"

    /** Every request gets an answer of a likely length. What gets asked often also changes every time. */
    private fun car(ecu: String, command: String): String? {
        val request = answers["$ecu $command"] ?: return "%02X00".format(command.toInt(16) + 0x40) // Fault codes: none.
        if ("$ecu $command" in silent) return null
        val echo = "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2)
        val moves = request.tier != Tier.once
        val tick = clock.wall() / 100
        return echo + when {
            // The second signal tells the truth here, as the catalog hopes.
            request == gear -> saying(gearKey) { (it == split.text) == stands() }
            request.signals.any { it.key == split.by } -> saying(split.by) { (it == split.says) == stands() }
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
        arrived.clear()
        gears.clear()
        elm = FakeElm(clock, ::car, { broadcasts() }, trouble = { trouble(it) }, setups = { setups(it) }, davids = adapter(), takesPairs = takesPairs)
        session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), catalog.subAddresses, catalog.plain, sleep = clock::sleep)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) { live += isLive }
            override fun answered(ts: Long) = store.answered(ts)
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
                store.record(ts, readings)
                readings.find { it.key == gearKey }?.let { gears += clock.mono() to it.text }
                for (reading in readings) arrived.getOrPut(reading.key) { mutableListOf() } += clock.mono()
            }
            override fun airFlow(isAsked: Boolean) { airFlow += clock.mono() to isAsked }
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            Poller(session, catalog, clock, events, capture, candidates, Tuner(), listenMs = 5).run({ look(); clock.mono() >= end }, { false })
        } finally {
            session.close()
            elm.disconnect()
            asked = elm.asked.zip(elm.sentAt).groupBy({ it.first }, { it.second })
        }
    }

    private fun open(name: String) { store = Store.open(File(folder.root, name)) { log += it } }

    /** When each request went out, without the second try right after a false `NO DATA`. */
    private fun times(request: String): List<Long> = (asked[request].orEmpty() + if (request in setOf("7E0 010D", "7E0 010C")) asked["7E0 010D0C"].orEmpty() else emptyList()).sorted().let { all ->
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
        val waits = untried.filter { it.tier == tier && it.isLong == isLong && it.name() !in silent && it.name() != AIR_FLOW }.map { gaps(it.name()) }
        val median = waits.flatten().sorted().median() / 1_000
        println("$tier${if (isLong) " behind 750" else ""}: ${waits.size} requests, a turn every $median s, longest ${waits.maxOf { it.lastOrNull() ?: 0 } / 1_000} s")
        return median
    }

    /** How old the values of these are at any moment between two times: the median and the worst, in ms. */
    private fun ages(name: String, requests: List<Request>, from: Long, to: Long): Pair<Long, Long> {
        val ages = requests.flatMap { request ->
            val times = arrived[request.signals.first().key].orEmpty()
            (from..to step 250).map { now -> now - (times.lastOrNull { it <= now } ?: (from - 1_000_000)) }
        }.sorted()
        println("$name: ${ages.median()} ms old, ${ages.last()} ms at worst")
        return ages.median() to ages.last()
    }

    private fun request(name: String) = catalog.requests.first { it.name() == name }
    private val mediumBehind750 get() = untried.filter { it.tier == Tier.medium && it.isLong }
    private val otherMedium get() = untried.filter { it.tier == Tier.medium && !it.isLong && it.signals.all { signal -> signal.raw } }

    private fun List<Long>.median() = getOrElse(size / 2) { Long.MAX_VALUE }

    @Test fun `every candidate gets a first try in 75 minutes of driving, the medium ones in the first three`() {
        open("first.db")
        silent = untried.filterIndexed { i, _ -> i % 3 == 0 }.map { it.name() }.toSet()
        var allMs = 0L
        var mediumMs = 0L
        val start = clock.mono()
        drive(6_000) {
            if (mediumMs == 0L && untried.all { it.tier != Tier.medium || candidates.of(it).tries > 0 }) mediumMs = clock.mono() - start
            if (allMs == 0L && untried.all { candidates.of(it).tries > 0 }) allMs = clock.mono() - start
        }
        println("A first try of all ${untried.size} takes ${allMs / 1_000} s, of the medium ones ${mediumMs / 1_000} s")
        assertTrue("$allMs ms", allMs in 1..4_500_000)
        assertTrue("$mediumMs ms", mediumMs in 1..180_000)
        assertTrue("in motion too", untried.any { candidates.of(it).answeredMoving > 0 })
        // The gear costs this slow adapter some of its rpm.
        assertTrue("${gaps("7E0 010C").average()}", gaps("7E0 010C").average() <= 1_600)
        assertEquals("$log", listOf(false, true), live)
        store.close()
    }

    /**
     * As on David's car with the adapter he has now: nobody behind 750 answers, neither does a third of the rest, and there's nothing to hear.
     */
    @Test fun `with a fast adapter, the untried ones are done in the first drives`() {
        open("vlink.db")
        adapter = { VLinkAdapter(Random(1)) }
        takesPairs = true
        broadcasts = { emptyList() }
        silent = untried.filterIndexed { i, it -> it.isLong || i % 3 == 0 }.map { it.name() }.toSet()
        val start = clock.mono()
        var shortMs = 0L
        var mediumMs = 0L
        var allMs = 0L
        fun areTried(which: (Request) -> Boolean) = untried.all { !which(it) || candidates.of(it).tries > 0 }
        drive(5_400) {
            val now = clock.mono() - start
            if (mediumMs == 0L && areTried { it.tier == Tier.medium }) mediumMs = now
            if (shortMs == 0L && areTried { !it.isLong }) shortMs = now
            if (allMs == 0L && areTried { true }) allMs = now
        }
        fun tried(untilS: Long) = untried.count { (times(it.name()).firstOrNull() ?: Long.MAX_VALUE) - start <= untilS * 1_000 }
        println("V-LINK: medium after ${mediumMs / 1_000} s, all not behind 750 after ${shortMs / 1_000} s, all ${untried.size} after ${allMs / 1_000} s")
        println("V-LINK: tried after 15, 30, 60 min: ${tried(900)}, ${tried(1_800)}, ${tried(3_600)}")
        for ((name, atMost) in listOf("7E0 010D" to 1_085, "7E0 010C" to 1_160, "7E2 218A" to 1_220, "7E0 0105" to 11_200, gear.name() to 2_500)) gaps(name).let {
            println("V-LINK: $name every ${it.average().toInt()} ms, 95% within ${it[it.size * 95 / 100]}, ${it.last()} at worst")
            assertTrue("$name every ${it.average()}", it.average() <= atMost)
        }
        println("V-LINK: ${elm.sent.count { it.second == "ATMA" }} listens")
        // 0.12.0 was done with all of them after 29 minutes, and with the short ones after 16. Now they get a sixth of the time, so what works comes first.
        assertTrue("$shortMs $allMs", shortMs in 1..1_700_000 && allMs in 1..2_650_000)
        store.close()
    }

    /**
     * Before proven candidates filled the gaps, 18 of them made 1,296 questions an hour. The speed went out every 1,079 ms, and rpm
     * and current every 1,305 ms, on the same adapter. That was David's first one, which also takes no two values in one question here.
     */
    @Test fun `proven candidates fill the gaps, and what's fast stays fast`() {
        proveAll()
        open("proven.db")
        val rows = drive(3_600).let { store.unconfirmed(1_000_000) }
        assertEquals("$log", listOf(false, true), live)
        val late = mutableListOf<String>()
        // The engine runs nearly all the time here. The fuel needs this one every ten seconds or so, and the engine load makes room for it.
        val air = gaps(AIR_FLOW)
        println("Air flow: every ${air.average().toInt()} ms, median ${air.median()}, ${air.last()} at worst, ${air.count { it > 25_000 }} of ${air.size} too late")
        if (air.average() > 15_000 || air.count { it > 25_000 } > air.size / 20) late += "air flow every ${air.average()} ms"
        for ((request, atMost) in mapOf("7E0 010D" to 1_110, "7E0 010C" to 1_620, "7E2 218A" to 1_660, "7E0 0105" to 12_000, "7E0 0142" to 64_000)) {
            val average = gaps(request).average()
            println("$request: every ${average.toInt()} ms")
            if (average > atMost) late += "$request every $average ms"
        }
        // The first seconds ask for everything at once.
        assertTrue("${gaps("7E0 010D")}", gaps("7E0 010D").last() < 2_500)
        // Every candidate answers here, and the car won't answer all. The `once` ones don't get a second turn in an hour.
        for ((tier, isLong, atMostS) in listOf(
            Triple(Tier.medium, false, 65), Triple(Tier.medium, true, 95), Triple(Tier.slow, false, 400),
        )) usualWait(tier, isLong).let { if (it > atMostS) late += "$tier, behind 750: $isLong, every $it s" }
        assertEquals(emptyList<String>(), late)
        println("${rows.size} rows, ${rows.sumOf { it.toJson().length + 1L } / 1_000} kB of JSON, ${rows.count { it.key.startsWith("raw_") }} raw")
        assertTrue("the server takes no longer text", rows.maxOf { it.text?.length ?: 0 } < 1_000)
        store.close()
    }

    @Test fun `a drive asks the medium ones again within three minutes, and everything within two hours`() {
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
        assertTrue(medium <= 180 && short <= 7_000 && all <= 7_200)
        store.close()
    }

    @Test fun `while the car stands, the medium ones are fresh, and the speed is as fast as on the road`() {
        // What this adapter loses is luck, so one drive proves little: this is about the average, and how often it goes well.
        val seeds = 6
        val sums = sortedMapOf<String, Long>()
        fun add(what: String, value: Long) { sums.merge(what, value, Long::plus) }
        fun count(what: String, isGood: Boolean) = add(what, if (isGood) 1 else 0)
        for (seed in 1..seeds) {
            candidates.startOver()
            proveAll()
            adapter = { DavidsAdapter(Random(seed)) }
            open("standing$seed.db")
            val start = clock.mono()
            stands = { clock.mono() - start in 600_000 until 1_200_000 }
            drive(1_800)
            for ((state, from) in listOf("moving" to 200_000L, "standing" to 630_000L)) {
                val to = start + from + 390_000
                // This adapter loses answers, and without a fresh one the app doesn't claim to know.
                val told = gears.filter { it.first in start + from..to }.groupingBy { it.second }.eachCount()
                if (state == "moving") assertTrue("$told", told.keys.none { it in setOf(split.text, split.standing, split.otherwise) })
                else {
                    assertTrue("$told", told.keys.all { it in setOf(split.standing, split.text) })
                    add("standing, percent of gears told", 100L * (told[split.standing] ?: 0) / told.values.sum())
                }
                val speeds = times("7E0 010D").filter { it in start + from..to }.zipWithNext { a, b -> b - a }
                add("$state, speed every", speeds.average().toLong())
                count("$state, no late speed", speeds.max() < 2_100)
                for ((name, requests) in listOf(
                    "medium behind 750" to mediumBehind750, "other medium" to otherMedium, "gear" to listOf(gear), "rpm" to listOf(request("7E0 010C")),
                    "current" to listOf(request("7E2 218A")), "coolant" to listOf(request("7E0 0105")),
                )) add("$state, age of $name", ages("$seed $state, $name", requests, start + from, to).first)
            }
            // It notices with the next speed, and rpm is back in the round after that.
            val drivesOff = arrived.getValue("rpm").filter { it >= start + 1_200_000 }.take(20)
            add("driving off, first rpm", drivesOff.first() - start - 1_200_000)
            add("driving off, rpm every", drivesOff.zipWithNext { a, b -> b - a }.average().toLong())
            store.close()
        }
        val rates = sums.mapValues { (what, sum) -> if ("late" in what) sum else sum / seeds }
        println("RATE pace: $rates")
        // On the right, moving and standing, what 0.14.0 got here. Twelve seeds in place of six moved the averages by a few percent, and coolant and the first rpm by more.
        // Nobody looks in this test. Until 0.13.0, a standing car's raw medium ones were 12 and 10 s old, at the cost of rpm and current, which every screen needs more.
        fun limit(what: String, atMost: Double) = "$what: ${rates.getValue(what)}, at most ${atMost.toLong()}".takeIf { rates.getValue(what) > atMost }
        val late = listOf(
            "speed every" to (1_101 to 1_167), "age of rpm" to (831 to 1_724), "age of current" to (1_121 to 2_420), "age of gear" to (1_679 to 1_256),
            "age of medium behind 750" to (32_286 to 26_619), "age of other medium" to (33_480 to 27_696),
        ).flatMap { (what, before) ->
            val room = if (what == "speed every") 1.02 else 1.15
            listOf(limit("moving, $what", before.first * room), limit("standing, $what", before.second * room))
        } + listOf(
            limit("moving, age of coolant", 7_174 * 1.3), limit("standing, age of coolant", 6_892 * 1.3), limit("driving off, rpm every", 1_433 * 1.2),
            limit("driving off, first rpm", 2_500.0),
        )
        assertEquals("$rates", emptyList<String>(), late.filterNotNull())
        for (state in listOf("moving", "standing")) assertTrue("a speed later than 2.1 s: $rates", rates.getValue("$state, no late speed") >= seeds - 1)
        assertTrue("$rates", rates.getValue("standing, percent of gears told") >= 60) // 74 in 0.12.0.
    }

    @Test fun `one that hangs in the middle of a batch is the only one to blame`() {
        proveAll()
        open("batch.db")
        stands = { true }
        val culprit = mediumBehind750[1]
        trouble = { if (it == (culprit.ask as Ask.Query).command && elm.asked.last() == culprit.name()) Trouble.SILENT else null }
        repeat(2) { drive(200) }
        assertEquals(listOf(culprit), untried.filter { candidates.of(it).disturbed > 0 })
        assertTrue(mediumBehind750.all { it == culprit || times(it.name()).isNotEmpty() })
        store.close()
    }

    @Test fun `when one of several costs the speed, they're asked one by one until it shows which did it`() {
        proveAll()
        open("jam.db")
        stands = { true }
        val culprit = mediumBehind750[1]
        var jammed = false
        trouble = {
            if (elm.asked.last() == culprit.name()) jammed = true
            null
        }
        setups = {
            if (it == "ATZ") jammed = false
            if (it == "010D" && jammed) "NO DATA" else null
        }
        drive(400)
        assertEquals("$log", listOf(culprit), untried.filter { candidates.of(it).disturbed > 0 })
        assertTrue("$log", log.any { "one at a time" in it })
        store.close()
    }

    @Test fun `silent candidates don't slow down the proven ones or the everyday ones`() {
        silent = untried.filterIndexed { i, _ -> i % 2 == 0 }.map { it.name() }.toSet()
        proveAll(except = silent)
        open("silent.db")
        drive(1_800)
        assertEquals("$log", listOf(false, true), live)
        assertTrue("${gaps("7E0 010D").average()}", gaps("7E0 010D").average() <= 1_130)
        assertTrue("${gaps("7E0 010C").average()}", gaps("7E0 010C").average() <= 1_600)
        assertTrue(usualWait(Tier.medium, isLong = false) <= 85)
        store.close()
    }

    @Test fun `one that hangs the adapter costs the others nothing`() {
        proveAll()
        open("trouble.db")
        val culprit = untried.first { it.name() == "7E0 2145" }
        trouble = { if (elm.asked.last() == culprit.name()) Trouble.SILENT else null }
        drive(3_600) // Its turn is about once an hour.
        assertEquals(1, times("7E0 2145").size)
        assertEquals(1, candidates.of(culprit).disturbed)
        // That ended the connection. The next one goes on without it.
        drive(900)
        assertEquals("rests for the day", 0, times("7E0 2145").size)
        assertEquals("$log", listOf(false, true, false, true), live)
        assertTrue("${gaps("7E0 010D").average()}", gaps("7E0 010D").average() <= 1_110)
        assertTrue(otherMedium.all { it == culprit || times(it.name()).isNotEmpty() })
        store.close()
    }

    @Test fun `one miss of the air flow costs minutes, not the day, and nobody counts meanwhile`() {
        proveAll()
        open("air.db")
        var hangs = 1
        trouble = { if (it == "0110" && hangs-- > 0) Trouble.SILENT else null }
        drive(900) // It ends with the hang.
        val hung = times(AIR_FLOW).last()
        airFlow.clear()
        drive(900)
        assertFalse("not while it rests", airFlow.first().second)
        val back = times(AIR_FLOW).first() - hung
        println("The air flow is back after ${back / 1_000} s")
        assertTrue("$back", back in 300_000..330_000)
        assertTrue(airFlow.last().second)
        store.close()
    }

    @Test fun `an adapter that hangs on the air flow every time is left alone for the day`() {
        proveAll()
        open("hangs.db")
        trouble = { if (it == "0110") Trouble.SILENT else null }
        val hung = mutableListOf<Long>()
        val start = clock.mono()
        while (clock.mono() - start < 3 * 3_600_000) {
            drive(600)
            hung += asked[AIR_FLOW].orEmpty()
        }
        println("Hung after ${hung.map { (it - start) / 60_000 }} min")
        assertEquals("the first one and three more tries", 4, hung.size)
        assertTrue(hung.zipWithNext { a, b -> b - a }.zipWithNext().all { (a, b) -> b > a * 1.5 })
        store.close()
    }

    @Test fun `the airbag computer is asked only after a minute of standing still`() {
        open("airbags.db")
        val start = clock.mono()
        fun second() = (clock.mono() - start) / 1_000
        // A long red light, then a stop.
        stands = { second() in 60 until 110 || second() in 200 until 400 }
        // The debug server goes by the same rule.
        val parked = mutableListOf<Long>()
        drive(600) { if (session.isParked()) parked += second() }
        assertTrue("$parked", parked.first() in 260..262 && parked.last() in 398..401)
        val asked = times("780 2104").map { (it - start) / 1_000 }
        println("780 2104 after $asked s")
        assertTrue("$asked", asked.all { it in 260..401 })
        assertTrue("soon, though nearly everything else is still untried: $asked", asked.first() <= 270)
        assertTrue("often enough to try the belts: $asked", asked.size >= 8)
        store.close()
    }

    companion object {
        /** It has a pace of its own while the engine runs. */
        const val AIR_FLOW = "7E0 0110"

        /** About 750, some of each kind: behind 750 (twelve commands), with a filter (four), and without. */
        fun madeUp(): String {
            fun one(header: String, command: String, tier: Tier) = """{"header": $header, "command": "$command", "tier": "$tier", "status": "candidate",
                "source": "made up", "signals": [{"key": "raw_made_up_${(header.filter(Char::isLetterOrDigit) + command).lowercase()}", "name": "Made up", "raw": true}]}"""
            fun some(count: Int, header: String, tier: Tier, from: Int) = List(count) { one(header, "22F%03X".format(from + it), tier) }
            fun behind(subAddress: String) = """"750", "sub_address": "$subAddress""""
            // A few behind one sub-address share a setup, and a single one doesn't.
            val requests = some(8, behind("40"), Tier.medium, 0) + listOf("C3", "C4", "DE", "F7").map { one(behind(it), "21FF", Tier.medium) } +
                some(300, behind("2A"), Tier.once, 0x600) +
                some(10, """"7E3"""", Tier.slow, 0x200) + some(100, """"7E3"""", Tier.once, 0x300) + some(330, """"7D5"""", Tier.once, 0x400)
            fun signal(key: String, more: String) = """{"key": "$key", "name": "Made up", "bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0, $more}"""
            // Nothing like a real one: a lamp whose blue and green look the same, and a temperature that may settle it.
            val known = listOf(
                """{"header": "7D5", "command": "21F1", "tier": "quick", "status": "tried", "source": "made up", "signals": [${signal(
                    "lamp", """"map": {"70": "red", "90": "blue/green"}, "split": {"text": "blue/green", "standing": "green", "otherwise": "blue", "by": "lamp_heat", "says": "cold"}""",
                )}]}""",
                """{"header": "7E3", "command": "21F2", "tier": "slow", "status": "tried", "source": "made up", "signals": [${signal("lamp_heat", """"map": {"200": "cold", "17": "warm"}""")}]}""",
            )
            return """{"version": 1, "requests": [${(known + requests).joinToString()}]}"""
        }

        val STANDARD_LENGTH = Regex("\"(01[0-9A-F]{2})\": (\\d)").findAll(File("../../catalog/validate/catalog.go").readText())
            .associate { it.groupValues[1] to it.groupValues[2].toInt() }
    }
}
