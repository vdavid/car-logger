package com.veszelovszki.car.core

import com.sun.net.httpserver.HttpServer
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.GZIPInputStream
import kotlin.random.Random

/** Time passes only when someone sleeps or the adapter works, so a whole drive takes a second. */
class FakeClock(start: Long = 1_798_473_600_000) : Clock {
    private val wall = AtomicLong(start)
    private val mono = AtomicLong(5_000)
    override fun wall() = wall.get()
    override fun mono() = mono.get()
    override fun sleep(millis: Long) = pass(millis)
    fun pass(millis: Long) {
        wall.addAndGet(millis)
        mono.addAndGet(millis)
    }

    fun setWall(value: Long) = wall.set(value)
}

/**
 * The frames of an ISO-TP answer from the ECU behind [header], padded as Toyota does. [payload] includes the echo. Behind
 * 750, [subAddress] takes the first byte of every frame.
 */
fun frames(header: String, payload: String, subAddress: String = ""): List<String> {
    val id = "%03X".format(header.toInt(16) + 8) + subAddress
    val size = payload.length / 2
    val room = 14 - subAddress.length
    if (size * 2 <= room) return listOf(id + "%02X".format(size) + payload.padEnd(room, '0'))
    val rest = payload.drop(room - 2).chunked(room).mapIndexed { i, part -> id + "2%X".format((i + 1) % 16) + part.padEnd(room, '0') }
    return listOf(id + "1%03X".format(size) + payload.take(room - 2)) + rest
}

/** What the adapter does with one command, other than answering it. */
enum class Trouble { DROPS_MID_ANSWER, GARBAGE, SILENT, SLOW, CUT_SHORT }

/**
 * How David's adapter differs from an ELM327, measured on the moving car on 2026-12-28: answers take 119 to 210 ms, about
 * 6% are a false `NO DATA` after 110 ms, some prompts come twice with the second one late, and a space doesn't stop it.
 */
open class DavidsAdapter(private val random: Random, val sticking: Sticking? = null) {
    private var falseRun = 0
    open fun isFalseNoData(): Boolean {
        if (falseRun == 0 && random.nextInt(100) < 3) falseRun = random.nextInt(1, 4)
        return falseRun > 0 && falseRun-- > 0
    }
    /** On 2026-12-29 half of the good answers took under 130 ms, and one in ten over 220. A setting takes 20 ms. */
    open fun answerMs() = if (random.nextInt(10) == 0) random.nextLong(180, 260) else random.nextLong(118, 170)
    open fun settingMs() = 22L

    /** The same for a question to one ECU, by its header, for an adapter that was measured that closely. */
    open fun answerMs(ecu: String) = answerMs()

    /** What a `NO DATA` takes on top of [answerMs]. */
    open val silenceMs = 0L
    open fun promptsTwice() = random.nextInt(20) == 0
}

/**
 * The adapter since 2026-12-29, measured that evening over 7,000 commands: half of the answers take under 135 ms and one in ten over 176, half
 * of the settings under 17 ms and one in ten over 62, and a `NO DATA` 240 ms. None of them was false.
 */
class VLinkAdapter(private val random: Random) : DavidsAdapter(random) {
    override fun isFalseNoData() = false
    override fun answerMs() = if (random.nextInt(8) == 0) random.nextLong(165, 260) else random.nextLong(124, 150)
    override fun settingMs() = if (random.nextInt(8) == 0) random.nextLong(40, 100) else random.nextLong(13, 21)
    override val silenceMs = 105L
    override fun promptsTwice() = false
}

/** How a question goes out, as far as that may matter to the adapter. */
data class Manner(val afterAti: Boolean, val setsHeader: Boolean, val gapMs: Long, val spaces: Boolean, val fixedTiming: Boolean)

/**
 * What David's adapter did on 2026-12-29: now and then it stops hearing the car. The answers pile up in a queue of six, each question
 * gets a `NO DATA`, and the one that finds the queue full mostly gets everything at once. A reset doesn't help, and a search for the protocol fails as long.
 * [odds] is how likely a question starts that, and [cures] the settings that end it. Both are guesses, so tests try several.
 */
class Sticking(private val random: Random, private val odds: (Manner) -> Double, private val cures: (String) -> Boolean) {
    var isStuck = false
        private set
    var times = 0
        private set
    private val queue = mutableListOf<String>()

    fun hears(command: String) {
        if (cures(command)) release()
    }

    private fun release() {
        isStuck = false
        queue.clear()
    }

    /** What the adapter prints for an answer of these frames: all of the queue, or nothing. */
    fun print(frames: List<String>?, manner: Manner): List<String>? {
        if (!isStuck) {
            isStuck = random.nextDouble() < odds(manner)
            if (isStuck) times++
            return if (isStuck) null else frames
        }
        // Nobody tells the car to go on, so a long answer stays at its first frame.
        frames?.first()?.let { queue += it }
        if (queue.size < 6) return null
        // Now and then even a full queue doesn't wake it up.
        val all = queue.toList().takeIf { random.nextInt(4) > 0 }
        if (all == null) queue.clear() else release()
        return all
    }
}

/**
 * An ELM327 on streams that by itself only hears 7E8 to 7EF. [car] returns the payload, echo included, or null for NO DATA. Refuses to run anything the gate
 * should have stopped.
 */
class FakeElm(
    private val clock: FakeClock,
    private val car: (header: String, command: String) -> String?,
    /** Everything on the bus during one listen. */
    private val broadcasts: () -> List<String> = { emptyList() },
    private val trouble: (command: String) -> Trouble? = { null },
    private val davids: DavidsAdapter? = null,
    /** Another answer to a command, in place of the usual one. */
    private val setups: (command: String) -> String? = { null },
    /** Frames that fit in one listen before the buffer is full. */
    private val buffer: Int = 60,
    /** Only a reset gets rid of a group's filter. */
    private val keepsFilters: Boolean = false,
    /** False for an adapter that says `?` to `ATTA`. */
    private val takesTester: Boolean = true,
    /** The car answers two values of service 01 in one question. Nobody has tried that on the real one before 0.14.0. */
    private val takesPairs: Boolean = false,
) {
    val sent = CopyOnWriteArrayList<Pair<String, String>>()

    /** The same with the spaces ahead of it. */
    val typed = CopyOnWriteArrayList<String>()

    /** The same with the sub-address, `750/2A 2130`. */
    val asked = CopyOnWriteArrayList<String>()

    /** When each of [sent] went out. */
    val sentAt = CopyOnWriteArrayList<Long>()

    /** `620/7FF`: the ID and the bits that count. */
    @Volatile var filter = ""
    @Volatile var isListening = false
    private var header = "7DF"
    private var subAddress = ""

    /** With a sub-address, only answers that start with this get through. */
    private var tester = "F1"
    private var last = ""
    private var owesPrompt = false
    private var isHung = false
    private var isSearching = false
    private var isAfterAti = false
    private var setsHeader = false
    private var fixedTiming = false
    private var quietSince = clock.mono()
    private val bytes = LinkedBlockingQueue<Int>()
    private val typing = StringBuilder()

    fun disconnect() = bytes.put(-1)
    private fun say(text: String) = text.forEach { bytes.put(it.code) }

    val input = object : InputStream() {
        private var ended = false
        override fun read(): Int = if (ended) -1 else bytes.take().also { ended = it < 0 }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            val byte = read()
            if (byte < 0) return -1
            b[off] = byte.toByte()
            return 1
        }
    }

    val output = object : OutputStream() {
        override fun write(b: Int) = when (b.toChar()) {
            ' ' -> if (davids == null && (isListening || isHung)) stopListening() else typing.append(' ').let { } // Otherwise it ignores spaces.
            '\r' -> run(typing.toString().also { typing.clear() })
            else -> typing.append(b.toChar()).let { }
        }
    }

    private fun stopListening() {
        isListening = false
        isHung = false
        clock.pass(60)
        say("STOPPED\r\r>")
    }

    private fun passes(frame: String): Boolean {
        if (filter.isEmpty()) return true
        val (id, mask) = filter.split('/').map { it.toInt(16) }
        return frame.take(3).toInt(16) and mask == id and mask
    }

    private fun answer(ecu: String, command: String): String? {
        if (!command.startsWith("01") || command.length != 6) return car(ecu, command)
        if (!takesPairs) return null
        return "41" + (car(ecu, command.take(4)) ?: return null).drop(2) + (car(ecu, "01" + command.drop(4)) ?: return null).drop(2)
    }

    private fun run(text: String) {
        val command = text.trimStart()
        if (command.isEmpty()) return if (isListening) stopListening() else run(last)
        last = command
        // After the next command is out, so it looks like that one's answer.
        if (owesPrompt) say(">")
        owesPrompt = davids?.promptsTwice() == true
        check(!isListening) { "$command while listening" }
        val manner = Manner(isAfterAti, setsHeader, clock.mono() - quietSince, text != command, fixedTiming)
        val sticking = davids?.sticking
        clock.pass(if (command.startsWith("AT")) davids?.settingMs() ?: 30 else davids?.answerMs(header) ?: 70)
        quietSince = clock.mono()
        if (command.startsWith("AT")) {
            sticking?.hears(command)
            if (command == "ATI") isAfterAti = true
            if (command.startsWith("ATSH")) setsHeader = true
            if (command == "ATAT0") fixedTiming = true
            if (command == "ATAT1" || command == "ATZ") fixedTiming = false
            if (command.startsWith("ATSP")) isSearching = command == "ATSP0"
        } else {
            isAfterAti = false
            setsHeader = false
        }
        sentAt += clock.mono()
        sent += header to command
        typed += text
        asked += (if (subAddress.isEmpty()) header else "$header/$subAddress") + " $command"
        val answer = setups(command)
        if (answer != null) return say("$answer\r\r>")
        when {
            command == "ATZ" -> {
                header = "7DF"
                filter = ""
                subAddress = ""
                tester = "F1"
                say("ATZ\r\r\rELM327 v2.1\r\r>")
            }
            command == "ATI" -> say("ELM327 v2.1\r\r>")
            command == "ATMA" -> {
                clock.pass(400)
                val heard = broadcasts().filter(::passes)
                say(heard.take(buffer).joinToString("") { it + "\r" })
                isListening = heard.size <= buffer
                if (!isListening) say("BUFFER FULL\r\r>")
            }
            command.startsWith("AT") -> {
                if (command.startsWith("ATSH")) header = command.drop(4)
                if (command.matches(Regex("ATCRA..."))) filter = command.drop(5) + "/7FF"
                if (command.startsWith("ATCF")) filter = command.drop(4) + "/7FF"
                if (command.startsWith("ATCM")) filter = filter.take(4) + command.drop(4)
                if (command.startsWith("ATTA")) {
                    if (!takesTester) return say("?\r\r>")
                    tester = command.drop(4)
                }
                if (command.startsWith("ATCEA")) subAddress = command.drop(5)
                if (command in setOf("ATAR", "ATCRA") && !(keepsFilters && !filter.endsWith("7FF"))) filter = ""
                say("OK\r\r>")
            }
            else -> {
                check(command.take(2) in setOf("01", "02", "03", "06", "07", "09", "0A", "21", "22")) { "not read-only: $command" }
                val isFalse = davids?.isFalseNoData() == true
                val ecu = if (subAddress.isEmpty()) header else "$header/$subAddress"
                val lines = if (isFalse) null else answer(ecu, command)?.let { frames(header, it, subAddress) }
                    ?.filter { subAddress.isEmpty() || it.drop(3).startsWith(tester) }
                    ?.filter { if (filter.isEmpty()) it.startsWith("7E") else passes(it) }?.ifEmpty { null }
                    .let { if (sticking == null) it else sticking.print(it, manner) }
                if (lines == null) clock.pass(davids?.silenceMs ?: 0)
                val isLost = isSearching && sticking != null && lines == null
                if (isLost) clock.pass(6_250) else if (lines != null) isSearching = false
                quietSince = clock.mono()
                val whole = (lines ?: listOf(if (isLost) "UNABLE TO CONNECT" else "NO DATA")).joinToString("\r")
                when (trouble(command)) {
                    null -> say("$whole\r\r>")
                    Trouble.DROPS_MID_ANSWER -> { say(whole.take(6)); disconnect() }
                    Trouble.GARBAGE -> say("\u0000${whole.take(5)}#%${whole.drop(6)}\r<RX ERROR\r\r>")
                    Trouble.CUT_SHORT -> say("${whole.dropLast(4)}\r\r>")
                    Trouble.SILENT -> { isHung = true; say(whole.take(4)) }
                    Trouble.SLOW -> { clock.pass(2_500); say("$whole\r\r>") }
                }
            }
        }
    }
}

/** The server's contract for uploads, in memory. */
class FakeServer : AutoCloseable {
    val samples = sortedMapOf<Long, String>()
    val requests = CopyOnWriteArrayList<List<Long>>()
    val devices = mutableSetOf<String>()

    /** Overrides the answer before anything is stored. */
    @Volatile var refuse: (List<JSONObject>) -> Pair<Int, String>? = { null }

    /** Commits, then drops the connection without an answer. */
    @Volatile var swallowAnswers = 0

    private val http = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/v1/samples") { exchange ->
            val upload = JSONObject(GZIPInputStream(exchange.requestBody).readBytes().decodeToString())
            val array = upload.getJSONArray("samples")
            val batch = List(array.length()) { array.getJSONObject(it) }
            val (status, body) = if (exchange.requestHeaders.getFirst("Authorization") != "Bearer secret") {
                401 to "{}"
            } else synchronized(samples) { refuse(batch) ?: store(upload.getString("device"), batch) }
            if (status == 200 && swallowAnswers > 0) {
                swallowAnswers--
                exchange.close()
                return@createContext
            }
            exchange.sendResponseHeaders(status, body.length.toLong())
            exchange.responseBody.use { it.write(body.toByteArray()) }
        }
        start()
    }
    val url = "http://127.0.0.1:${http.address.port}"

    private fun store(device: String, batch: List<JSONObject>): Pair<Int, String> {
        devices += device
        requests += batch.map { it.getLong("seq") }
        batch.firstOrNull { samples[it.getLong("seq")].let { old -> old != null && old != it.toString() } }
            ?.let { return 409 to """{"error":"different content","seq":${it.getLong("seq")}}""" }
        for (sample in batch) samples[sample.getLong("seq")] = sample.toString()
        return 200 to """{"acked_through":999999999,"stored":${batch.size},"duplicates":0}"""
    }

    fun all() = samples.values.map(::JSONObject)
    override fun close() = http.stop(0)
}

/** What a power cut leaves: the files as they are on disk, with the old process never closing them. */
fun crashCopy(db: File, into: File): File {
    into.mkdirs()
    for (suffix in listOf("", "-wal")) File(db.path + suffix).let { if (it.exists()) it.copyTo(File(into, db.name + suffix)) }
    return File(into, db.name)
}
