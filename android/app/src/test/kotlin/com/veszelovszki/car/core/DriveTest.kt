package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

private class Killed : RuntimeException()

/** The whole core against a scripted adapter: poller, decoder, store, and upload. */
@RunWith(RobolectricTestRunner::class)
class DriveTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val server = FakeServer()
    private val began = clock.mono()
    private val seconds get() = (clock.mono() - began) / 1_000

    // The car
    @Volatile private var ignition = true
    @Volatile private var speed = 0
    @Volatile private var km = 380_400
    private val unsupported = mutableSetOf<String>()

    /** What the car really answered, as the signal would read. */
    private val said = mutableSetOf<Pair<String, Double>>()

    private fun car(header: String, command: String): String? {
        if (!ignition) return null
        if (command in unsupported) return null
        fun say(key: String, value: Number, payload: String) = payload.also { said += key to value.toDouble() }
        return when ("$header $command") {
            "7E0 010D" -> say("speed_kmh", speed, "410D%02X".format(speed))
            "7E0 010C" -> (speed * 40 + (seconds % 7).toInt()).let { say("rpm", it / 4.0, "410C%04X".format(it)) }
            "7E0 0105" -> say("coolant_c", 50, "41055A")
            "7E0 2128" -> say("odometer_km", km, "6128%06X".format(km))
            "7E2 2192" -> "6192" + "50000350800608" + "00".repeat(8)
            "7C0 2129" -> "7F2112"
            else -> null
        }
    }

    private val catalog = Catalog.parse(
        """{"version":1,"requests":[
        ${request("7E0", "010D", "fast", "standard", "speed_kmh", 8)},
        ${request("7E0", "010C", "fast", "standard", "rpm", 16, div = 4)},
        ${request("7E0", "0105", "medium", "standard", "coolant_c", 8, add = -40)},
        ${request("7E2", "2192", "medium", "tried", "hv_block_min_v", 16)},
        ${request("7C0", "2129", "slow", "tried", "fuel_l", 8)},
        ${request("7E0", "2128", "once", "candidate", "odometer_km", 24)},
        {"listen":"620","tier":"medium","status":"candidate","signals":[${signal("door_bits", 8, offset = 40)}]}
        ]}""",
    )

    private fun request(header: String, command: String, tier: String, status: String, key: String, bits: Int, div: Int = 1, add: Int = 0) =
        """{"header":"$header","command":"$command","tier":"$tier","status":"$status","signals":[${signal(key, bits, div, add)}]}"""

    private fun signal(key: String, bits: Int, div: Int = 1, add: Int = 0, offset: Int = 0) =
        """{"key":"$key","bit_offset":$offset,"bit_length":$bits,"signed":false,"mul":1,"div":$div,"add":$add}"""

    // The phone
    private lateinit var file: File
    private lateinit var store: Store
    private var davids: DavidsAdapter? = null
    private var trouble: (String) -> Trouble? = { null }
    private lateinit var elm: FakeElm
    private lateinit var session: ElmSession
    private val live = mutableListOf<Boolean>()
    private val stored = mutableListOf<Triple<Long, String, Double?>>()
    private var onReadings: (before: Boolean) -> Unit = {}
    private val log = mutableListOf<String>()

    private val events = object : PollerEvents {
        override fun live(isLive: Boolean) { live += isLive }
        override fun answered(ts: Long) = store.answered(ts)
        override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
            onReadings(true)
            for (reading in store.record(ts, readings)) stored += Triple(ts, reading.key, reading.num)
            onReadings(false)
        }
        override fun log(line: String) { log += line }
    }

    private fun connect(onSession: () -> Unit = {}, stop: () -> Boolean): Poller.End {
        elm = FakeElm(clock, ::car, { listOf("6200000000000200000") }, { command -> trouble(command) }, davids)
        val motion = MotionRule(catalog, clock)
        session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), motion::refusal)
        try {
            session.initialize()
            onSession()
            return Poller(session, catalog, motion, clock, events).run(stop, watching = { false })
        } finally {
            session.close()
            elm.disconnect()
        }
    }

    private fun forSeconds(duration: Long): () -> Boolean {
        val end = clock.mono() + duration * 1_000
        return { clock.mono() >= end }
    }

    private fun asked(command: String) = elm.sent.count { it.second == command }
    private fun open() { store = Store.open(file) { log += it } }

    @Before fun newPhone() { file = File(folder.root, "samples.db") }

    @After fun close() = server.close()

    @Test fun `every tier keeps its pace, and candidates wait until parked`() {
        open()
        var firstOdometer = 0L
        connect {
            if (asked("2128") > 0 && firstOdometer == 0L) firstOdometer = seconds
            seconds >= 300
        }
        assertTrue("odometer after $firstOdometer s", firstOdometer in 10..14)
        assertTrue("speed ${asked("010D")}", asked("010D") in 230..305)
        assertTrue("rpm ${asked("010C")}", asked("010C") in 200..305)
        assertTrue("coolant ${asked("0105")}", asked("0105") in 26..32)
        assertTrue("listening ${asked("ATMA")}", asked("ATMA") in 24..31)
        assertEquals("at connect, and at the clean stop", 2, asked("2128"))
        assertTrue("fuel is refused, so it's asked less and less: ${asked("2129")}", asked("2129") in 3..4)
        assertTrue(store.unconfirmed(10_000).any { it.key == "door_bits" && it.num == 32.0 })
        assertFalse(elm.isListening)
        assertEquals("", elm.filter)
    }

    @Test fun `in motion no candidate goes out, and the odometer is read right after stopping`() {
        open()
        speed = 50
        connect(stop = forSeconds(400))
        assertEquals(0, asked("2128"))
        assertEquals(0, asked("ATMA"))
        assertTrue("tried ones run", asked("2192") > 30)

        var stoppedAt = 0L
        speed = 0
        connect {
            if (seconds > 430 && stoppedAt == 0L) speed = 50
            if (seconds > 500 && stoppedAt == 0L) { speed = 0; km = 380_409; stoppedAt = seconds }
            stoppedAt > 0 && stored.any { it.second == "odometer_km" && it.third == 380_409.0 }
        }
        assertTrue("after ${seconds - stoppedAt} s", seconds - stoppedAt < 16)
    }

    @Test fun `ignition off slows everything down, then lets the adapter go`() {
        open()
        connect(stop = forSeconds(60))
        val before = seconds
        val end = connect {
            if (seconds > before + 60) ignition = false
            false
        }
        assertEquals(Poller.End.CAR_ASLEEP, end)
        assertEquals(listOf(false, true, false), live.takeLast(3))
        assertTrue("${seconds - before} s", seconds - before in 655..700)
        val quiet = elm.sent.filter { !it.second.startsWith("AT") }.takeLast(40)
        assertTrue("only the speed", quiet.all { it.second == "010D" })
        assertTrue("${asked("010D")}", asked("010D") < 60 + 20 + 24 + 25 + 5)
    }

    @Test fun `David's adapter stays live for a whole drive, and candidates still wait until parked`() {
        for (seed in 1..5) {
            file = File(folder.root, "steady$seed.db")
            open()
            ignition = true
            live.clear()
            stored.clear()
            log.clear()
            davids = DavidsAdapter(Random(seed))
            val start = clock.mono()
            var stoppedAt = 0L
            var tooSoon = 0
            var looked = 0
            connect {
                // A minute of driving, half a minute at a red light.
                val moving = (clock.mono() - start) / 1_000 % 90 < 60
                if (moving) speed = 47 else if (speed > 0) { speed = 0; stoppedAt = clock.mono() }
                for (i in looked until elm.sent.size) {
                    val candidate = elm.sent[i].second in setOf("2128", "ATMA")
                    if (candidate && (speed > 0 || clock.mono() - stoppedAt < 10_000)) tooSoon++
                }
                looked = elm.sent.size
                clock.mono() - start >= 600_000
            }
            assertEquals("seed $seed: $log", listOf(false, true), live)
            assertEquals(0, tooSoon)
            assertTrue("speed ${asked("010D")}", asked("010D") >= 550)
            assertTrue("odometer", stored.any { it.second == "odometer_km" })
            assertTrue("coolant ${asked("0105")}: a false NO DATA must not slow it down", asked("0105") >= 50)
            assertTrue("refused, so rarer", asked("2129") in 3..7)
            store.close()
        }
    }

    @Test fun `David's adapter still notices when the car goes off`() {
        open()
        davids = DavidsAdapter(Random(1))
        var offAt = 0L
        var noticedAfter = 0L
        connect {
            if (seconds >= 60 && offAt == 0L) { ignition = false; offAt = clock.mono() }
            if (offAt > 0 && live.last() == false) noticedAfter = clock.mono() - offAt
            noticedAfter > 0
        }
        assertTrue("$noticedAfter ms", noticedAfter in 7_000..13_000)
    }

    @Test fun `an unsupported request doesn't stay backed off after the next start`() {
        open()
        unsupported += "0105"
        connect {
            if (seconds == 600L) ignition = false
            if (seconds == 700L) { ignition = true; unsupported.clear() }
            seconds > 730
        }
        assertTrue(stored.any { it.second == "coolant_c" })
    }

    @Test fun `manual setup keeps the poller out of the way, then gets undone`() {
        open()
        var set = false
        connect {
            if (!set && seconds > 20) {
                set = true
                session.send("ATCRA7C8")
            }
            seconds > 120
        }
        val restart = elm.sent.indexOfLast { it.second == "ATZ" }
        assertTrue("reset", restart > 7)
        val manual = elm.sent.indexOfFirst { it.second == "ATCRA7C8" }
        assertTrue(elm.sent.subList(manual + 1, restart).all { it.second in setOf("010D", "ATSH7E0") })
        assertTrue("polls on", elm.sent.drop(restart).any { it.second == "0105" })
    }

    @Test fun `the session itself refuses untried hex in motion`() {
        open()
        speed = 30
        var refused = 0
        connect {
            for (hex in listOf("2128", "0902", "22F190")) {
                try { session.request("7E0", hex) } catch (_: com.veszelovszki.car.elm.CommandRefused) { refused++ }
            }
            session.request("7E0", "0100")
            seconds > 20
        }
        assertTrue(refused > 3)
        assertEquals(0, asked("2128") + asked("0902") + asked("22F190"))
    }

    /** Drives with everything going wrong, killing the app at random, and compares the server with what the car said. */
    @Test fun `a bad day loses, repeats, and invents nothing`() {
        for (seed in 1..3) badDay(Random(seed), seed)
    }

    private fun badDay(random: Random, seed: Int) {
        said.clear()
        stored.clear()
        server.samples.clear()
        server.requests.clear()
        server.devices.clear()
        file = File(folder.root, "day$seed/samples.db")
        ignition = true
        var kills = 0
        var drops = 0
        var end = clock.mono() + 40 * 60_000
        trouble = { command ->
            if (command.startsWith("AT") || random.nextInt(60) > 0) null
            else Trouble.entries[random.nextInt(Trouble.entries.size)].also { if (it == Trouble.DROPS_MID_ANSWER) drops++ }
        }
        onReadings = { if (random.nextInt(400) == 0) throw Killed() }
        var step = 0L
        fun live() {
            val minute = clock.mono() / 60_000
            if (minute == step) return
            step = minute
            speed = if (random.nextInt(3) == 0) 0 else random.nextInt(1, 120)
            km += speed / 60
            ignition = random.nextInt(12) > 0
        }

        open()
        while (clock.mono() < end) {
            val uploader = Uploader(store, server.url, "secret", clock) {}
            try {
                connect {
                    live()
                    if (random.nextInt(300) == 0) {
                        if (random.nextInt(3) == 0) server.swallowAnswers = 1
                        uploader.sendAll()
                    }
                    if (random.nextInt(4_000) == 0) {
                        clock.pass(3_600_000)
                        end += 3_600_000
                        uploader.sendAll()
                    }
                    clock.mono() >= end
                }
            } catch (_: Killed) {
                kills++
                file = crashCopy(file, File(folder.root, "day$seed-$kills"))
                open()
            }
            clock.pass(5_000)
        }
        server.swallowAnswers = 0
        assertTrue("kills $kills, drops $drops", kills > 0 && drops > 0)

        val uploader = Uploader(store, server.url, "secret", clock) {}
        assertTrue(uploader.sendAll())
        clock.pass(3_600_000)
        assertTrue(uploader.sendAll())
        assertEquals(0, store.pending)
        assertEquals("the phone is empty", 0, store.confirmedOnce(10, Long.MAX_VALUE / 2).size)
        assertEquals("one install", 1, server.devices.size)
        assertEquals("nothing refused", 0, store.refused)

        val arrived = server.all()
        assertEquals("no gaps", (1L..arrived.size).toList(), server.samples.keys.toList())
        assertEquals("no reading under two seqs", arrived.size, arrived.map { it.getLong("ts") to it.getString("key") }.toSet().size)
        for (sample in arrived) {
            val key = sample.getString("key")
            if (key in setOf("hv_block_min_v", "door_bits")) continue
            assertTrue("invented $sample", key to sample.getDouble("num") in said)
        }
        // Everything the store took is there: as itself, or as the same value less than a minute earlier.
        val byKey = arrived.groupBy { it.getString("key") }
        for ((ts, key, num) in stored) {
            val last = byKey.getValue(key).last { it.getLong("ts") <= ts }
            assertEquals("$key at $ts", num!!, last.getDouble("num"), 0.0)
            assertTrue(ts - last.getLong("ts") < 60_000)
        }
        assertNull(uploader.error)
        val km = byKey["odometer_km"].orEmpty().map { it.getDouble("num") }
        assertEquals(km.sorted(), km)
        assertFalse("odometer_km_rejected" in byKey)
        onReadings = {}
        trouble = { null }
    }
}
