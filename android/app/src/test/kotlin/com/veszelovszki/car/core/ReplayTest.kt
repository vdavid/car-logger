package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.json.JSONObject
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
 * What the adapter took for each question and each setting in the car on 2026-12-30: 91 seconds of version 0.13.0, parked and in READY. Everything got an answer
 * then, and still the screens said “unknown”. The file has times and nothing else: no answer, and no request that isn't in the public catalog.
 */
class Record {
    class Row(val at: Long, val kind: String, val ms: Long, val key: String)

    val rows = javaClass.getResourceAsStream("/adapter-pace.tsv")!!.bufferedReader().readLines().filter { !it.startsWith("#") }
        .map { line -> line.split('\t').let { Row(it[0].toLong(), it[1], it[2].toLong(), it[3]) } }
    val settings = rows.filter { it.kind == "set" }
    val questions = rows.filter { it.kind != "set" && it.kind != "listen" }

    /** From one command's reply to the next command, unless the app had nothing to ask. */
    val betweenMs = rows.zipWithNext { a, b -> b.at - b.ms - a.at }.filter { it in 0..20 }.average().toLong()
}

/** Plays the recorded times in their order, over and over: those of the same ECU, or of any for one that wasn't asked much. */
class RecordedAdapter(private val record: Record, from: Int) : DavidsAdapter(Random(1)) {
    private val byEcu = record.questions.groupBy { it.kind }.filterValues { it.size >= 20 }
    private val turns = HashMap<String, Int>().withDefault { from }
    private fun next(kind: String, rows: List<Record.Row>): Long {
        val turn = turns.getValue(kind)
        turns[kind] = turn + 1
        return rows[turn % rows.size].ms + record.betweenMs
    }

    override fun isFalseNoData() = false
    override fun promptsTwice() = false
    override fun settingMs() = next("set", record.settings)
    override fun answerMs(ecu: String) = byEcu[ecu]?.let { next(ecu, it) } ?: next("any", record.questions)
}

@RunWith(RobolectricTestRunner::class)
class ReplayTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val record = Record()
    private val log = mutableListOf<String>()
    private var catalog = Catalog.parse(File("../../catalog/signals.json").readText(), PaceTest.madeUp())
    private var answers = catalog.requests.associateBy { "$it" }
    private val arrived = mutableMapOf<String, MutableList<Long>>()
    private val live = mutableListOf<Boolean>()
    private var kmh = 0
    private var trouble: (String) -> Trouble? = { null }
    private var isSilent: (String) -> Boolean = { false }

    /** By signal, the readings' own times. */
    private val stamped = mutableMapOf<String, MutableList<Long>>()
    private var splits = Splits(catalog)
    private var isAmbiguous = false
    private lateinit var elm: FakeElm

    /** The real private catalog, for whoever has it: what the screens show from there takes the most setup. */
    private fun usePrivate(json: String) {
        catalog = Catalog.parse(File("../../catalog/signals.json").readText(), json)
        answers = catalog.requests.associateBy { "$it" }
        splits = Splits(catalog)
    }

    /** With something in it for every signal that isn't raw, or nobody would go on asking. */
    private fun sensible(request: Request): String {
        val data = ByteArray(24) { (0x20 + it).toByte() }
        for (signal in request.signals) if (!signal.raw) {
            val bits = signal.bits ?: (signal.bitOffset until signal.bitOffset + signal.bitLength).toList()
            val value = signal.map.entries.firstOrNull { it.value != signal.split?.text }?.key
                ?: (((signal.min ?: continue) + (signal.max ?: continue)) / 2 - signal.add).let { (it * signal.div / signal.mul).toLong() }
            for ((i, bit) in bits.withIndex()) {
                val mask = 0x80 shr bit % 8
                data[bit / 8] = (if (value shr (bits.size - 1 - i) and 1 == 1L) data[bit / 8].toInt() or mask else data[bit / 8].toInt() and mask.inv()).toByte()
            }
        }
        return data.joinToString("") { "%02X".format(it) }
    }

    private fun car(ecu: String, command: String): String? {
        val request = answers["$ecu $command"] ?: return "%02X00".format(command.toInt(16) + 0x40)
        if (isSilent(command)) return null
        val echo = "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2)
        return echo + when {
            command == "010D" -> "%02X".format(kmh)
            command == "2128" -> "05CCDB"
            command.startsWith("01") -> "3A3A3A3A".take(2 * PaceTest.STANDARD_LENGTH.getOrDefault(command, 4))
            command.startsWith("06") -> "0B2400000000FFFF" + command.drop(2) + "0C2400010000FFFF"
            request.signals.any { it.key == MADE_UP_GEAR } -> if (isAmbiguous && kmh == 0) "5A" else "46"
            request.signals.any { it.key == "lamp_heat" } -> if (isAmbiguous && kmh == 0) "C8" else "11"
            request.signals.any { it.key == "steering_deg" } -> "0000008000000000"
            command == "213C" -> "00".repeat(8)
            // Speeds and torques of the motors and the engine. Their zero is in the middle, so other bytes would be out of range, and dropped.
            command in setOf("2161", "2162", "2167", "2168", "2149") -> "80".repeat(8)
            command == "2181" -> "5200".repeat(9)
            else -> sensible(request)
        }
    }

    /** As in the car that day: a good part of the candidates had answered before, and hundreds hadn't been tried. */
    private fun candidates() = Candidates(log = { log += it }).also { books ->
        catalog.requests.filter { it.isCandidate }.forEachIndexed { i, request ->
            if (request.tier != Tier.once || i % 4 == 0) books.record(request, Outcome.ANSWERED, false, "", clock.wall())
        }
    }

    private fun drive(seconds: Long, from: Int, screen: Map<String, Long>, tuner: Tuner = Tuner()) {
        val end = clock.mono() + seconds * 1_000
        arrived.clear()
        stamped.clear()
        live.clear()
        elm = FakeElm(clock, ::car, davids = RecordedAdapter(record, from), trouble = { trouble(it) })
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 1_000, resyncMs = 1_000, strayMs = 100), catalog.subAddresses, catalog.plain, sleep = clock::sleep)
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) { live += isLive }
            override fun answered(ts: Long) {}
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { for (reading in readings) {
                arrived.getOrPut(reading.key) { mutableListOf() } += clock.mono()
                stamped.getOrPut(reading.key) { mutableListOf() } += ts
            } }
            override fun log(line: String) { log += line }
        }
        val capture = Capture(CaptureLog(File(folder.root, "captures.jsonl")) { log += it }, clock, { true }, { log += it }, listenMs = 5, isMoving = { kmh > 0 })
        try {
            session.initialize()
            Poller(session, catalog, clock, events, capture, candidates(), tuner, listenMs = 5, splits = splits, showing = { screen }).run({ clock.mono() >= end }, { true })
        } finally {
            session.close()
            elm.disconnect()
        }
    }

    private class Ages(val median: Long, val most: Long, val worst: Long) {
        override fun toString() = "%.1f / %.1f / %.1f".format(java.util.Locale.ROOT, median / 1e3, most / 1e3, worst / 1e3)
    }

    /** How old a value is at any moment: the median, 19 of 20 moments, and the worst. */
    private fun ages(times: List<Long>, from: Long, to: Long): Ages {
        val ages = (from..to step 100).map { now -> now - (times.lastOrNull { it <= now } ?: (from - 99_000)) }.sorted()
        return Ages(ages[ages.size / 2], ages[ages.size * 95 / 100], ages.last())
    }

    /** The first and the last seconds of the record don't count, since nobody knows what was before. Never asked in it: as old as the record is long, or more. */
    @Test fun `in the car that day, nearly everything but the speed was old`() {
        val to = record.rows.last().at
        val worst = listOf("speed_kmh", "rpm", "hv_current_a", "hv_soc_pct").associateWith { key ->
            val times = record.questions.filter { it.key == key }.map { it.at }
            if (times.isEmpty()) null else ages(times, times.first(), to).also { println("RECORD $key: $it") }
        }
        assertTrue(worst.getValue("speed_kmh")!!.worst < 1_500)
        assertTrue(worst.getValue("rpm")!!.worst > 20_000 && worst.getValue("hv_current_a")!!.worst > 20_000)
        assertEquals("the charge wasn't asked for once", null, worst.getValue("hv_soc_pct"))
    }

    /** Runs a screen from several places in the record, and returns the ages of what it shows, as far as the catalog has it. */
    private fun replay(keys: Map<String, Long>, kmh: Int, firstMs: Long = 20_000): Map<String, Ages> {
        this.kmh = kmh
        val all = keys.keys.filter { key -> catalog.requests.any { request -> request.signals.any { it.key == key } } }.associateWith { mutableListOf<Ages>() }
        for (from in listOf(0, 7, 19)) {
            val start = clock.mono()
            drive(300, from, keys)
            assertEquals("$log", listOf(false, true), live)
            for ((key, ages) in all) ages += ages(arrived[key].orEmpty(), start + firstMs, start + 295_000)
        }
        return all.mapValues { (_, ages) -> Ages(ages.map { it.median }.average().toLong(), ages.maxOf { it.most }, ages.maxOf { it.worst }) }
    }

    /** 19 of 20 moments within what the page wants, and the worst one of a quarter of an hour at most [roomMs] over it. */
    private fun check(name: String, keys: Map<String, Long>, ages: Map<String, Ages>, roomMs: Long, most: Double = 1.0) {
        for ((key, age) in ages) println("REPLAY $name, $key: $age")
        val late = ages.filter { (key, age) -> age.most > keys.getValue(key) * most || age.worst > keys.getValue(key) + roomMs }
        assertEquals("$name: ${late.mapValues { "${it.value}" }}", emptySet<String>(), late.keys)
    }

    @Test fun `every value on the open screen is fresh, at the pace of the record`() = checkScreens(SCREENS)

    @Test fun `also with everything that the private catalog can show`() {
        usePrivate(privateCatalog ?: return)
        val screens = SCREENS.mapValues { (_, keys) -> keys.mapKeys { (key, _) -> if (key == MADE_UP_GEAR) "gear" else key } }
        // The Car screen wants more than the adapter can do, so everything is a little late there.
        checkScreens(screens, roomMs = 4_000, most = 1.25, firstMs = 60_000, leastTried = 5)
    }

    private fun checkScreens(screens: Map<String, Map<String, Long>>, roomMs: Long = 1_200, most: Double = 1.0, firstMs: Long = 20_000, leastTried: Int = 15) {
        val late = mutableListOf<String>()
        for ((screen, keys) in screens.filterValues { it.isNotEmpty() }) for (kmh in listOf(0, 47)) {
            try { check("$screen at $kmh km/h", keys, replay(keys, kmh, firstMs), roomMs, most) } catch (e: AssertionError) { late += "${e.message}" }
            val tried = elm.asked.toSet().count { asked -> answers[asked]?.isCandidate == true }
            println("REPLAY $screen at $kmh km/h: $tried different candidates in five minutes")
            if (tried < leastTried) late += "$screen at $kmh km/h: only $tried candidates"
        }
        assertEquals(emptyList<String>(), late)
    }

    @Test fun `what's only watched goes out while a screen shows it, and never otherwise`() {
        usePrivate(
            """{"version": 1, "requests": [{"header": "7D5", "command": "21F3", "tier": "once", "status": "tried", "only_watched": true, "source": "made up", "signals": [
                {"key": "teapot", "name": "Made up", "unit": "", "bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0, "min": 0, "max": 255}]}]}""",
        )
        drive(700, 0, SCREENS.getValue("drive"))
        assertEquals(0, elm.asked.count { it == "7D5 21F3" })
        val start = clock.mono()
        drive(300, 0, SCREENS.getValue("drive") + ("teapot" to 10_000))
        assertTrue("${ages(arrived.getValue("teapot"), start + 20_000, start + 295_000)}", ages(arrived.getValue("teapot"), start + 20_000, start + 295_000).worst <= 11_200)
    }

    @Test fun `each answer of a batch has the time when it came`() {
        kmh = 47
        val off = clock.wall() - clock.mono()
        drive(120, 0, SCREENS.getValue("drive"))
        val came = elm.asked.zip(elm.sentAt).groupBy({ it.first }, { it.second + off })
        for ((key, request) in listOf("parking_brake" to "7B0 211F", "steering_deg" to "7B0 2147")) {
            assertTrue(stamped.getValue(key).size > 10)
            assertEquals(key, emptyList<Long>(), stamped.getValue(key) - came.getValue(request).toSet())
        }
        val apart = stamped.getValue("steering_deg").count { it in stamped.getValue("parking_brake") }
        assertEquals("both in one batch, and never at the same time", 0, apart)
    }

    /** One that never makes sense, or that fell silent, isn't on the screen anyway. It must not keep time free for itself. */
    @Test fun `a shown value that fails doesn't stall the others`() {
        val keys = SCREENS.getValue("energy")
        kmh = 47
        for ((what, fails) in mapOf<String, (Int) -> Unit>(
            "always broken" to { trouble = { if (it == "015B") Trouble.CUT_SHORT else null } },
            "silent after one answer" to { var answers = 1; isSilent = { it == "015B" && answers-- <= 0 } },
        )) {
            trouble = { null }
            isSilent = { false }
            fails(0)
            val start = clock.mono()
            drive(300, 0, keys)
            assertEquals("$log", listOf(false, true), live)
            val ages = (keys - "hv_soc_pct").filterKeys { it in arrived }.mapValues { (key, _) -> ages(arrived.getValue(key), start + 30_000, start + 295_000) }
            check("energy, charge $what", keys, ages, roomMs = 1_200)
            val rest = ages(arrived["raw_7e2_2181"].orEmpty(), start + 60_000, start + 295_000)
            assertTrue("$what, the background goes on: $rest", rest.worst < 45_000)
            val tried = elm.asked.toSet().count { asked -> answers[asked]?.isCandidate == true }
            assertTrue("$what, candidates go on: $tried", tried >= 15)
            assertTrue("$what, and it's asked again now and then", elm.asked.count { it == "7E2 015B" } in 4..60)
        }
    }

    /** A standing car's gear takes two questions, once the second one has proved itself on the road (`Splits`). */
    @Test fun `also while a second signal has to tell the gear`() {
        isAmbiguous = true
        // The car screen's values come from seven computers, which is about all that the adapter can do then.
        for ((screen, roomMs) in listOf("drive" to 1_200L, "car" to 2_500L)) {
            splits = Splits(catalog, log = { log += it })
            for (speed in listOf(47, 0)) {
                kmh = speed
                drive(400, 0, SCREENS.getValue(screen))
            }
            check("$screen, standing, with two questions for the gear", SCREENS.getValue(screen), replay(SCREENS.getValue(screen), 0), roomMs)
            assertTrue("$log", log.any { "tells blue/green apart" in it })
            log.clear()
        }
    }

    /** The battery's history keeps one answer a minute, and only of the newest drives. The rest is what the trips and the fuel are counted from. */
    @Test fun `what the trips and the history live on goes on behind every screen`() {
        val needs = mapOf("speed_kmh" to 3, "rpm" to 7, "hv_current_a" to 8, "hv_soc_pct" to 90, "coolant_c" to 40, "maf_g_s" to 30, "raw_7e2_2181" to 90)
        for ((screen, keys) in SCREENS) {
            kmh = 47
            val start = clock.mono()
            drive(600, 3, keys)
            for ((key, seconds) in needs) {
                val age = ages(arrived[key].orEmpty(), start + 60_000, start + 595_000)
                println("BEHIND $screen, $key: $age")
                assertTrue("$screen, $key: $age", age.worst <= seconds * 1_000)
            }
        }
    }

    @Test fun `the setup takes a small part of the time`() {
        kmh = 47
        drive(300, 0, SCREENS.getValue("drive"))
        val (settings, questions) = elm.sent.partition { it.second.startsWith("AT") }
        val before = record.settings.size.toDouble() / record.questions.size
        val now = settings.size.toDouble() / questions.size
        println("SETUP: %.1f settings per question, %.1f before".format(now, before))
        assertTrue("$now, $before", now < before * 0.75)
    }

    private companion object {
        const val MADE_UP_GEAR = "lamp"
        /** What the page asks for, in ms, by screen. `ui/src/logic/showing.test.ts` keeps the file as the page has it. */
        val SCREENS: Map<String, Map<String, Long>> = JSONObject(File("../../catalog/showing-golden.json").readText()).let { screens ->
            screens.keys().asSequence().associateWith { screen ->
                screens.getJSONObject(screen).let { wishes -> wishes.keys().asSequence().associate { (if (it == "gear") MADE_UP_GEAR else it) to wishes.getLong(it) * 1_000 } }
            }
        }
    }
}
