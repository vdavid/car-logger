package com.veszelovszki.car.core

import com.veszelovszki.car.elm.AdapterQuirks
import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import com.veszelovszki.car.elm.Filter
import org.json.JSONObject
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

/** For 0x127. */
private val GEAR_FILTER = "ATCF%03X".format(Filter.ofGroup(0x127, 1)!!.id)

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
    @Volatile private var hybridCodes: String? = "4300"
    private val unsupported = mutableSetOf<String>()
    private var personalAnswer: String? = null
    private val quirks = AdapterQuirks()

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
            "7E0 03", "7E0 07", "7E2 07" -> "%02X00".format(command.toInt(16) + 0x40)
            "7E2 03" -> hybridCodes
            "750/2A 2130" -> "6130A5A3A6A700"
            "7E2 21FF" -> personalAnswer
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
        ${request("7E0", "2128", "once", "tried", "odometer_km", 24)},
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
    private var bus: () -> List<String> = { listOf("6200000000000200000") }
    private var setups: (String) -> String? = { null }
    private var keepsFilters = false
    private var takesTester = true
    private var capture: Capture? = null
    private var candidates = Candidates()
    private var asks = catalog
    private var trouble: (String) -> Trouble? = { null }
    private lateinit var elm: FakeElm
    private lateinit var session: ElmSession
    private val live = mutableListOf<Boolean>()
    private val measured = mutableListOf<Triple<Long, Double, Boolean>>()
    private val silent = mutableListOf<Boolean?>()
    private val stored = mutableListOf<Triple<Long, String, Double?>>()
    private var onReadings: (before: Boolean) -> Unit = {}
    private val log = mutableListOf<String>()

    private val events = object : PollerEvents {
        override fun live(isLive: Boolean) { live += isLive }
        override fun silent(isCarOn: Boolean?) { silent += isCarOn }
        override fun answered(ts: Long) = store.answered(ts)
        override fun adapterVolts(ts: Long, volts: Double, isFirst: Boolean) {
            measured += Triple(seconds, volts, isFirst)
            store.adapterVolts(ts, volts, isFirst)
        }
        override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
            onReadings(true)
            for (reading in store.record(ts, readings)) stored += Triple(ts, reading.key, reading.num)
            onReadings(false)
        }
        override fun measured(ts: Long, tier: Tier, readings: List<Reading>) {
            store.measured(ts, readings)
            for (reading in readings) stored += Triple(ts, reading.key, reading.num)
        }
        override fun log(line: String) { log += line }
    }

    private fun connect(onSession: () -> Unit = {}, stop: () -> Boolean): Poller.End {
        elm = FakeElm(clock, ::car, { bus() }, { command -> trouble(command) }, davids, { setups(it) }, keepsFilters = keepsFilters, takesTester = takesTester)
        session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), asks.subAddresses, asks.plain, quirks, clock::sleep)
        try {
            session.initialize()
            onSession()
            return Poller(session, asks, clock, events, capture, candidates, listenMs = 5).run(stop, watching = { false })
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

    @Test fun `every tier keeps its pace`() {
        open()
        var firstOdometer = 0L
        connect {
            if (asked("2128") > 0 && firstOdometer == 0L) firstOdometer = seconds
            seconds >= 300
        }
        assertTrue("odometer after $firstOdometer s", firstOdometer in 0..4)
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

    @Test fun `the odometer is read in motion too, and right after stopping`() {
        open()
        speed = 50
        var stoppedAt = 0L
        connect {
            if (seconds > 100 && stoppedAt == 0L) { speed = 0; km = 380_409; stoppedAt = seconds }
            stoppedAt > 0 && stored.any { it.second == "odometer_km" && it.third == 380_409.0 }
        }
        assertTrue("while driving", stored.any { it.second == "odometer_km" && it.third == 380_400.0 })
        assertTrue("after ${seconds - stoppedAt} s", seconds - stoppedAt < 16)
        assertEquals("at connect, after stopping, and at the clean stop", 3, asked("2128"))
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
        assertTrue("${asked("010D")}", asked("010D") < 60 + 20 + 3 * 24 + 25 + 5)
    }

    @Test fun `the adapter's voltmeter is read before the first question, and then once a minute`() {
        open()
        setups = { if (it == "ATRV") "13.6V" else null }
        connect(stop = forSeconds(300))
        assertTrue("${asked("ATRV")}", asked("ATRV") in 5..7)
        assertTrue(elm.sent.indexOfFirst { it.second == "ATRV" } < elm.sent.indexOfFirst { it.second == "010D" })
        assertEquals("only the first may be from a battery at rest", listOf(13.6 to true), measured.map { it.second to it.third })
        val own = stored.filter { it.second == "battery_12v" }
        assertTrue("$own", own.size in 4..6 && own.all { it.third == 13.6 })
        assertEquals("says where it's from", listOf("obd port"), store.unconfirmed(10_000).filter { it.key == "battery_12v_source" }.map { it.text })
        assertTrue("${longestSpeedGap()}", longestSpeedGap() <= 1_800)
    }

    @Test fun `nonsense from the voltmeter is no voltage`() {
        open()
        for (odd in listOf("3.6V", "?", "OK", "136V", "13.6")) {
            setups = { if (it == "ATRV") odd else null }
            connect(stop = forSeconds(150))
        }
        assertTrue(stored.none { it.second == "battery_12v" })
    }

    @Test fun `an adapter that misses the next answer after its voltmeter three times isn't asked for it any more`() {
        open()
        var isDeaf = false
        setups = { command ->
            if (command == "ATRV") { isDeaf = true; "13.6V" }
            else if (command == "010D" && isDeaf && live.lastOrNull() == true) { isDeaf = false; "NO DATA" }
            else null
        }
        connect(stop = forSeconds(900))
        // One more if another question came before the speed and got its answer.
        assertTrue("${asked("ATRV")} $log", asked("ATRV") in 4..5)
        assertTrue("$log", log.any { "voltage" in it })
    }

    @Test fun `after the ignition goes off, the battery's voltage comes with what's asked anyway`() {
        open()
        setups = { if (it == "ATRV") (if (ignition) "14.8V" else "12.9V") else null }
        connect(stop = forSeconds(60))
        val before = seconds
        connect {
            if (seconds > before + 60) ignition = false
            false
        }
        val off = store.adapterReadings().filter { it.mv == 12_900L }
        assertEquals("ten minutes until it lets the adapter go", 2, off.size)
        assertTrue("$off", off.all { it.sinceCarMs!! > 0 })
        assertTrue("${asked("ATRV")}", asked("ATRV") <= 1 + 21)
    }

    /** The adapter answers, and nothing from the car gets through. */
    private fun mute(volts: () -> String) {
        setups = { if (it == "ATRV") volts() else if (it.startsWith("AT")) null else "UNABLE TO CONNECT" }
    }

    @Test fun `a car that's on and silent isn't called off, and only a long silence brings a reset`() {
        open()
        mute { "15.7V" }
        connect(stop = forSeconds(530))
        assertEquals("no reset yet", 1, asked("ATZ"))
        assertEquals("searches", 2, asked("ATSP0"))
        assertTrue("voltage ${asked("ATRV")}", asked("ATRV") in 14..22)
        assertEquals("one reading could be left over from a car that was just switched off", listOf(null, true), silent.take(2))
        assertFalse("$silent", false in silent || null in silent.drop(1))
        assertTrue("speed ${asked("010D")}", asked("010D") in 60..90)
        assertTrue("only the speed", elm.sent.all { it.second.startsWith("AT") || it.second == "010D" })
    }

    @Test fun `a low, missing, or odd voltage means off, and resets nothing`() {
        open()
        for (volts in listOf("12.4V", "14.5V", "?", "OK", "0.0V")) {
            silent.clear()
            mute { volts }
            connect(stop = forSeconds(200))
            assertEquals(volts, setOf<Boolean?>(false), silent.toSet())
            assertEquals(volts, 1, asked("ATZ"))
        }
    }

    @Test fun `a fresh start that helps makes the car live`() {
        open()
        setups = { command ->
            when {
                command == "ATRV" -> "15.7V"
                command.startsWith("AT") || asked("ATZ") >= 2 -> null
                else -> "CAN ERROR"
            }
        }
        connect(stop = forSeconds(600))
        assertEquals(listOf(false, true), live)
        assertEquals("the car answers, so there's no reason for another", 2, asked("ATZ"))
    }

    @Test fun `a car that goes silent on the road is on, and one that's switched off is off`() {
        open()
        speed = 50
        connect {
            if (seconds > 60) mute { "15.6V" }
            seconds >= 120
        }
        assertEquals(listOf(false, true, false), live)
        assertEquals(listOf(null, true), silent.take(2))

        silent.clear()
        setups = { null }
        val before = seconds
        connect {
            if (seconds > before + 60) mute { "14.0V" }
            seconds >= before + 100
        }
        assertEquals(setOf<Boolean?>(false), silent.toSet())
    }

    @Test fun `a silent car that's on gets more patience, and not forever`() {
        open()
        mute { "15.7V" }
        val before = seconds
        assertEquals(Poller.End.NO_DATA, connect { false })
        assertTrue("${seconds - before} s", seconds - before in 3_600..3_700)

        // Ten minutes from when it was switched off, not from when it went silent.
        val again = seconds
        mute { if (seconds - again < 1_200) "15.7V" else "12.5V" }
        assertEquals(Poller.End.CAR_ASLEEP, connect { false })
        assertTrue("${seconds - again} s", seconds - again in 1_800..1_870)
    }

    @Test fun `a silent car doesn't undo what someone sets up by hand`() {
        open()
        mute { "15.7V" }
        var done = false
        connect {
            if (!done && seconds > 20) { session.send("ATSP6"); done = true }
            seconds >= 75
        }
        assertEquals(1, asked("ATZ"))
    }

    @Test fun `David's adapter stays live for a whole drive, lights and all`() {
        var coolant = 0
        for (seed in 1..5) {
            file = File(folder.root, "steady$seed.db")
            open()
            ignition = true
            live.clear()
            stored.clear()
            log.clear()
            davids = DavidsAdapter(Random(seed))
            val start = clock.mono()
            connect {
                // A minute of driving, half a minute at a red light.
                val moving = (clock.mono() - start) / 1_000 % 90 < 60
                speed = if (moving) 47 else 0
                clock.mono() - start >= 600_000
            }
            assertEquals("seed $seed: $log", listOf(false, true), live)
            assertTrue("speed ${asked("010D")}", asked("010D") >= 550)
            assertTrue("odometer", stored.any { it.second == "odometer_km" })
            assertTrue("seed $seed, coolant ${asked("0105")}", asked("0105") >= 25)
            coolant += asked("0105")
            assertTrue("refused, so rarer", asked("2129") in 3..7)
            store.close()
        }
        // On an unlucky drive, [Tuner] tries the way of version 0.2, and that one hardly asks for anything else for two minutes.
        assertTrue("coolant $coolant: a false NO DATA must not slow it down", coolant >= 5 * 50)
    }

    private fun captures() = CaptureLog(File(folder.root, "captures.jsonl")) { log += it }
    private fun capturing(captures: CaptureLog) = Capture(captures, clock, { true }, { log += it }, listenMs = 5).also { capture = it }

    /** The longest wait for a question about the speed, while the car was live. */
    private fun longestSpeedGap() = elm.sent.indices.filter { elm.sent[it].second == "010D" }.map { elm.sentAt[it] }
        .zipWithNext { a, b -> b - a }.max()

    @Test fun `capturing on David's adapter keeps the drive live and the speed fresh`() {
        // By chance this adapter loses the speed after one listen in 25. One drive of twenty minutes in about 40 has that three times in a row, like seed 2, and the capture then goes off, as it should.
        for ((i, seed) in listOf(1, 3).withIndex()) {
            file = File(folder.root, "capture$seed.db")
            open()
            live.clear()
            log.clear()
            davids = DavidsAdapter(Random(seed))
            val captures = captures()
            val capture = capturing(captures)
            val start = clock.mono()
            var tick = 0
            // A door that opens for half of every minute, a gear with a counter, a busy neighborhood, and one ID from the sweep.
            bus = {
                val door = if ((clock.mono() - start) / 30_000 % 2 == 0L) "20" else "00"
                listOf("6200000000000${door}0000", "3B60000", "2000102") +
                    List(30) { "127%016X".format(tick++) } + List(40) { "0B0%04X".format(it) } + List(40) { "0B4%04X".format(it) }
            }
            connect {
                val moving = (clock.mono() - start) / 1_000 in 300..400
                speed = if (moving) 47 else 0
                clock.mono() - start >= 1_200_000
            }
            assertEquals("seed $seed: $log", listOf(false, true), live)
            assertFalse("$log", capture.isOff)
            assertTrue("${longestSpeedGap()} ms", longestSpeedGap() <= 2_000)
            assertTrue("listens ${asked("ATMA")}", asked("ATMA") in 330..500)
            assertTrue("coolant ${asked("0105")}", asked("0105") >= 100)
            assertEquals("", elm.filter)
            assertTrue(store.unconfirmed(100_000).all { it.key in setOf("speed_kmh", "rpm", "coolant_c", "odometer_km", "hv_block_min_v", "door_bits", "fault_codes", "fault_codes_pending") })
            val byId = captures.summary().map(::JSONObject).associateBy { it.getString("id") }
            assertEquals(setOf("0B0", "0B4", "127", "3B6", "620", "200"), byId.keys)
            assertEquals("[5]", byId.getValue("620").getJSONArray("changedBytes").toString())
            assertEquals(2, byId.getValue("620").getInt("distinct"))
            assertTrue(byId.getValue("127").getInt("stored") <= 12 * 21 * (i + 1))
            store.close()
        }
    }

    @Test fun `listening trouble ends the capture and nothing else`() {
        open()
        val capture = capturing(captures())
        setups = { if (it == GEAR_FILTER) "?" else null }
        connect(stop = forSeconds(120))
        assertTrue(capture.isOff)
        assertEquals(1, asked(GEAR_FILTER))
        assertEquals(listOf(false, true), live)
        assertTrue(longestSpeedGap() <= 2_000)
        // The next connection doesn't try again.
        connect(stop = forSeconds(60))
        assertEquals(0, asked(GEAR_FILTER) + asked("ATCF600"))
    }

    @Test fun `a connection lost while listening isn't the capture's fault`() {
        open()
        val capture = capturing(captures())
        var drops = 0
        // Twice in a row, and in the middle of a listen.
        bus = {
            if (drops < 2) {
                drops++
                elm.disconnect()
            }
            emptyList()
        }
        repeat(2) { assertEquals(Poller.End.ADAPTER_GONE, connect(stop = forSeconds(60))) }
        assertFalse("$log", capture.isOff)
        connect(stop = forSeconds(60))
        assertTrue(asked("ATMA") > 10)
    }

    @Test fun `three connections in a row lost close to a listen end the listening, until someone wants it again`() {
        open()
        val capture = capturing(captures())
        asks = Catalog(catalog.requests.filter { it.ask is Ask.Query })
        // The first and the third in the middle of a listen, the second right after one.
        var dropsAt = "ATMA"
        setups = { command ->
            if (command == dropsAt && asked("ATMA") > 0) elm.disconnect()
            null
        }
        assertEquals(Poller.End.ADAPTER_GONE, connect(stop = forSeconds(60)))
        dropsAt = "010D"
        assertEquals(Poller.End.ADAPTER_GONE, connect(stop = forSeconds(60)))
        assertFalse(capture.isOff)
        dropsAt = "ATMA"
        assertEquals(Poller.End.ADAPTER_GONE, connect(stop = forSeconds(60)))
        assertTrue("$log", capture.isOff)
        connect(stop = forSeconds(60))
        assertEquals(0, asked("ATMA"))
        dropsAt = ""
        capture.startOver()
        connect(stop = forSeconds(60))
        assertTrue(asked("ATMA") > 10)
    }

    @Test fun `a connection lost far from any listen, or with good ones in between, doesn't count`() {
        open()
        val capture = capturing(captures())
        asks = Catalog(catalog.requests.filter { it.ask is Ask.Query })
        var dropsAfter = 0
        setups = { command ->
            if (command == "ATMA" && dropsAfter > 0 && asked("ATMA") >= dropsAfter) elm.disconnect()
            null
        }
        dropsAfter = 4
        repeat(4) { assertEquals(Poller.End.ADAPTER_GONE, connect(stop = forSeconds(60))) }
        assertFalse("each time after three good ones", capture.isOff)
        dropsAfter = 0
        repeat(5) {
            var last = 0
            var at = 0L
            // Two seconds after a listen, and before the next one.
            assertEquals(Poller.End.ADAPTER_GONE, connect {
                if (asked("ATMA") != last) { last = asked("ATMA"); at = clock.mono() }
                if (last == 3 && clock.mono() - at > 2_000) elm.disconnect()
                false
            })
        }
        assertFalse("$log", capture.isOff)
    }

    @Test fun `switched on again after trouble, it listens again`() {
        open()
        val capture = capturing(captures())
        var isBad = true
        setups = { if (it == GEAR_FILTER && isBad) "?" else null }
        connect(stop = forSeconds(60))
        assertTrue(capture.isOff)
        isBad = false
        connect(onSession = { capture.startOver() }, stop = forSeconds(60))
        assertFalse(capture.isOff)
        assertTrue("${asked("ATMA")}", asked("ATMA") > 10)
        assertTrue(asked(GEAR_FILTER) > 0)
    }

    @Test fun `a car with nothing to hear gets fewer listens, and one frame changes that`() {
        open()
        capturing(captures())
        bus = { emptyList() }
        asks = Catalog(catalog.requests.filter { it.ask is Ask.Query })
        val quietAt = seconds + 300
        connect { if (seconds >= quietAt) bus = { listOf("6200000000000200000") }; seconds >= quietAt + 600 }
        val listens = elm.sent.indices.filter { elm.sent[it].second == "ATMA" }.map { (elm.sentAt[it] - began) / 1_000 - (quietAt - 300) }
        assertTrue("$listens", listens.count { it < 200 } in 50..70 && listens.count { it in 200 until 300 } <= 5)
        assertTrue("$listens", listens.count { it >= 700 } > 50)
    }

    @Test fun `an adapter that keeps the filter after a listen gets a new one, and no more listens`() {
        open()
        val capture = capturing(captures())
        keepsFilters = true
        connect(stop = forSeconds(120))
        assertTrue("$log", capture.isOff)
        assertEquals("no reset", 1, asked("ATZ"))
        assertTrue(live.last() && asked("0105") > 8)
        assertTrue("${longestSpeedGap()}", longestSpeedGap() <= 2_500)
    }

    @Test fun `the car going off isn't the capture's fault`() {
        open()
        val capture = capturing(captures())
        connect {
            if (seconds == 60L) ignition = false
            if (seconds == 90L) ignition = true
            seconds >= 150
        }
        assertFalse("$log", capture.isOff)
        assertEquals(listOf(false, true, false, true), live)
    }

    @Test fun `the switch turns the capture off`() {
        open()
        capture = Capture(captures(), clock, { seconds < 60 }, { log += it }, listenMs = 5)
        connect(stop = forSeconds(120))
        val lastGroup = elm.sent.indexOfLast { it.second.startsWith("ATCF") }
        assertTrue((elm.sentAt[lastGroup] - began) / 1_000 in 50..61)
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
                session.send("ATCRA7CC")
            }
            seconds > 120
        }
        val restart = elm.sent.indexOfLast { it.second == "ATZ" }
        assertTrue("reset", restart > 7)
        val manual = elm.sent.indexOfFirst { it.second == "ATCRA7CC" }
        assertTrue(elm.sent.subList(manual + 1, restart).all { it.second in setOf("010D", "ATSH7E0") })
        assertTrue("polls on", elm.sent.drop(restart).any { it.second == "0105" })
    }

    /** The real catalog on David's adapter. */
    private fun drive(seed: Int, seconds: Long, now: () -> Int) {
        asks = realCatalog
        davids = DavidsAdapter(Random(seed))
        val stop = forSeconds(seconds)
        connect { speed = now(); stop() }
    }

    @Test fun `a drive tries every candidate, and the speed stays fresh`() {
        for (seed in 1..3) {
            file = File(folder.root, "real$seed.db")
            open()
            live.clear()
            log.clear()
            candidates = Candidates(log = { log += it })
            val captures = capturing(captures())
            drive(seed, 1_200) { if (seconds % 90 < 60) 47 else 0 }
            assertEquals("$log", listOf(false, true), live)
            assertFalse(captures.isOff)
            assertTrue("${longestSpeedGap()} ms", longestSpeedGap() <= 2_000)
            assertTrue("rpm ${asked("010C")}", asked("010C") > 550)
            assertTrue("coolant ${asked("0105")}", asked("0105") > 100)
            for (request in realCatalog.requests.filter { it.isCandidate }) {
                // It never stands still for a minute here.
                assertEquals("$request", !request.onlyStandingStill, candidates.of(request).tries >= 1)
            }
            assertTrue(stored.any { it.second == "tire_pressures_raw" })
            val fuel = candidates.of(realCatalog.requests.first { "$it" == "7C0 2129" })
            assertEquals("two refusals are enough: $fuel", Verdict.refused to 2, fuel.verdict to fuel.refused)
            // A miss right among others says nothing about the request, so it may be asked once more than the books say.
            assertTrue("$fuel", elm.sent.count { it == "7C0" to "2129" } - fuel.tries in 0..1)
            assertEquals("", elm.filter)
            store.close()
        }
    }

    @Test fun `one drive of eight minutes asks for everything once`() {
        open()
        drive(1, 480) { 0 }
        for (request in realCatalog.requests.filter { it.isCandidate }) {
            assertTrue("$request", asked((request.ask as Ask.Query).command) > 0)
        }
    }

    @Test fun `a candidate that upsets the adapter is left alone for the day`() {
        open()
        setups = { if (it == "ATCEA2A") "?" else null }
        drive(1, 400) { 50 }
        val tires = realCatalog.requests.first { "$it" == "750/2A 2130" }
        assertEquals(1, candidates.of(tires).disturbed)
        val others = realCatalog.requests.filter { "$it".startsWith("750/2A") && it != tires }.sumOf { candidates.of(it).tries }
        assertEquals(1, elm.sent.count { it.second == "ATCRA758" } - others)
        assertEquals(listOf(false, true), live)
        assertEquals("nothing left behind", "", elm.filter)
    }

    /** A real ELM327 drops answers that don't start with the tester address, and Toyota's start with the sub-address. */
    @Test fun `who's behind 750 gets heard, unless the adapter doesn't know the tester address`() {
        open()
        val tires = realCatalog.requests.first { "$it" == "750/2A 2130" }
        // It loses some, and what stayed silent once gets its next try two minutes later.
        drive(1, 400) { 0 }
        assertTrue("${candidates.of(tires)}", candidates.of(tires).answeredStill > 0)
        assertTrue(stored.any { it.second == "tire_pressures_raw" })
        candidates = Candidates()
        takesTester = false
        drive(1, 200) { 0 }
        assertEquals("tried, and nothing heard: ${candidates.of(tires)}", 0, candidates.of(tires).run { answeredStill + disturbed })
        assertTrue(candidates.of(tires).tries > 0)
        assertEquals(listOf(false, true, false, true), live)
    }

    @Test fun `with an adapter that can't take spaces, the speed goes on and nothing risky goes out`() {
        open()
        quirks.spaceHangs = 2
        drive(1, 120) { 50 }
        assertFalse(session.takesSpaces)
        val questions = elm.sent.map { it.second }.filter { !it.startsWith("AT") }.toSet()
        assertTrue("$questions", questions.containsAll(listOf("010D", "010C")) && questions.all(session::mayAsk))
        assertTrue(asked("010D") > 90)
        assertEquals(listOf(false, true), live)
        assertTrue("$log", log.size < 20)
    }

    @Test fun `a personal answer is stored, and neither logged nor kept in the books`() {
        open()
        candidates = Candidates(log = { log += it })
        val request = """{"header": "7E2", "command": "21FF", "tier": "medium", "status": "candidate", "source": "made up", "personal": true,
            "signals": [{"key": "raw_made_up", "name": "Made up", "raw": true}]}"""
        asks = Catalog.parse(File("../../catalog/signals.json").readText(), """{"version": 1, "requests": [$request]}""")
        personalAnswer = "61FF5EC12E7000"
        connect(stop = forSeconds(60))
        assertTrue(store.unconfirmed(10_000).any { it.key == "raw_made_up" && it.text == "5EC12E7000" })
        personalAnswer = "61EE5EC12E7000"
        connect(stop = forSeconds(60))
        val trial = candidates.of(asks.requests.last())
        assertTrue("$trial", trial.odd > 0 && trial.answeredStill > 0)
        assertFalse("$trial $log", "5EC12E" in "$trial $log")
    }

    @Test fun `no codes and no answer aren't the same`() {
        open()
        hybridCodes = null
        connect(stop = forSeconds(40))
        fun codes() = store.unconfirmed(10_000).filter { it.key == "fault_codes" }.map { it.text }
        assertEquals(emptyList<String>(), codes())
        assertEquals("$log", 1, log.count { it == "Fault codes stay unknown: 7E2 03 didn't say" })
        hybridCodes = "4300"
        connect(stop = forSeconds(40))
        assertEquals(listOf(""), codes())
        hybridCodes = "43020A800420"
        connect(stop = forSeconds(1_300))
        assertEquals("P0A80,P0420", codes().last())
        assertEquals("at connect and every ten minutes", 9, asked("03") + asked("07") - 3)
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
            if (key in setOf("hv_block_min_v", "door_bits", "fault_codes", "fault_codes_pending")) continue
            assertTrue("invented $sample", key to sample.getDouble("num") in said)
        }
        // Everything the store took is there: as itself, or as the same value less than a minute earlier.
        val byKey = arrived.groupBy { it.getString("key") }
        for ((ts, key, num) in stored) {
            val last = byKey.getValue(key).last { it.getLong("ts") <= ts }
            if (num != null) assertEquals("$key at $ts", num, last.getDouble("num"), 0.0)
            assertTrue(ts - last.getLong("ts") < 60_000)
        }
        assertNull(uploader.error)
        val trips = arrived.groupBy { it.getString("trip") }
        assertEquals("every trip has its summary", trips.keys, store.trips().map { it.id }.toSet())
        for (trip in store.trips()) {
            val top = trips.getValue(trip.id).filter { it.getString("key") == "speed_kmh" }.maxOfOrNull { it.getDouble("num") }
            assertEquals(top, trip.maxKmh)
            assertTrue("$trip", trip.electricMs <= trip.movingMs && trip.movingMs <= trip.lastAt - trip.startedAt)
        }
        val km = byKey["odometer_km"].orEmpty().map { it.getDouble("num") }
        assertEquals(km.sorted(), km)
        assertFalse("odometer_km_rejected" in byKey)
        onReadings = {}
        trouble = { null }
    }
}
