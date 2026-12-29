package com.veszelovszki.car.elm

import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread
import kotlin.concurrent.withLock

class CommandRefused(val command: String, reason: String) : Exception("refused: $reason")

/** [lines] are the adapter's lines as received, minus the echo, the prompt, and `SEARCHING...`. */
data class ElmReply(val command: String, val lines: List<String>, val timedOut: Boolean, val millis: Long, val isPersonal: Boolean = false) {
    val isOk get() = !timedOut && lines.lastOrNull() == "OK"

    /** What may be shown and logged. Of a personal answer only what surely says nothing: that there was none, or a refusal. */
    val shownLines get() = if (!isPersonal) lines else lines.map { if (it in harmless || refusal.matches(it)) it else HIDDEN }

    companion object {
        const val HIDDEN = "(personal, so it's only in the readings)"
        private val harmless = setOf("NO DATA", "?", "OK", "STOPPED", "BUFFER FULL", "CAN ERROR", "UNABLE TO CONNECT")

        /** With or without a sub-address, and the padding that Toyota uses. */
        private val refusal = Regex("7[0-9A-F]{2}([0-9A-F]{2})?037F2[12][0-9A-F]{2}(00)*")
    }
}

/** [offsetMs] counts from the start of listening. A line that isn't [whole] may have been cut short by the stop. */
data class HeardLine(val offsetMs: Long, val text: String, val whole: Boolean)

/** With [bufferFull], the adapter gave up early and frames are missing. */
data class ListenReply(val lines: List<HeardLine>, val bufferFull: Boolean, val millis: Long)

sealed interface ElmEvent {
    data class Request(val command: String) : ElmEvent
    data class Response(val reply: ElmReply) : ElmEvent
    data class Refused(val command: String, val reason: String) : ElmEvent
}

data class ElmTimeouts(
    val atMs: Long = 5_000,
    /** Generous: the first request makes the adapter search through the protocols. */
    val obdMs: Long = 15_000,
    val resyncMs: Long = 2_000,
    /** How long to wait for the real answer after a stray prompt, and for a listening adapter to stop. */
    val strayMs: Long = 700,
)

/**
 * One conversation with an ELM327 over any pair of streams. Callers on any thread queue up on one fair lock, so
 * exactly one request is in flight. Closing the streams' owner (the socket) is the caller's job.
 */
class ElmSession(
    private val input: InputStream,
    private val output: OutputStream,
    private val timeouts: ElmTimeouts = ElmTimeouts(),
    /** What the catalog has behind header 750. Nothing else there gets asked, also not over the debug server. */
    private val subAddresses: Set<String> = emptySet(),
    /** Requests by name, `7E0 2128`, whose answers mustn't get into [onEvent]. */
    private val personal: Set<String> = emptySet(),
    private val onEvent: (ElmEvent) -> Unit = {},
) : Closeable {
    private val lock = ReentrantLock(true)
    private val received = LinkedBlockingQueue<Int>()
    private val closed = CountDownLatch(1)

    /** Hex is refused until the adapter confirms `ATCAF1`. [CommandGate] says why. */
    private var formattingConfirmed = false

    /**
     * The header the adapter confirmed last, so asking the same ECU again needn't set it again. Null whenever that's in any doubt:
     * after a reset, a setup by hand, a time-out, or a request that its ECU didn't answer.
     */
    private var header: String? = null

    /** What goes ahead of every hex request, once the adapter showed that it ignores it. [resync] says why. */
    private var padding = PADDING

    /** Counts settings changed by hand since [initialize]. Not zero: the adapter isn't in its known state. */
    @Volatile var manualSetups = 0
        private set

    val isClosed get() = closed.count == 0L

    init {
        // Bluetooth streams have no read timeout, so a thread does the blocking reads.
        thread(name = "elm-reader", isDaemon = true) { readLoop() }
    }

    /** Returns the adapter's identification, for example `ELM327 v1.5`. */
    fun initialize(): String = lock.withLock {
        // If the adapter was busy, the first ATZ only interrupts it, hence the second try.
        var reset = send("ATZ")
        if (reset.lines.none { "ELM" in it }) reset = send("ATZ")
        // Without a reset, a sub-address from the last session could still be on.
        if (reset.lines.none { "ELM" in it }) throw IOException("ATZ answered ${reset.lines}, timed out: ${reset.timedOut}")
        for (command in listOf("ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0")) {
            val reply = send(command)
            if (!reply.isOk) throw IOException("$command answered ${reply.lines}, timed out: ${reply.timedOut}")
        }
        padding = PADDING
        if (exchange("ATI", padded = true).lines.none { "ELM" in it }) padding = ""
        manualSetups = 0
        reset.lines.lastOrNull() ?: "unknown"
    }

    /** Sends one command after the gate allows it. Throws [CommandRefused] or [IOException]. */
    fun send(raw: String): ElmReply {
        val command = gate(raw)
        return lock.withLock {
            val isSetup = command.startsWith("AT") && command !in questions
            if (isSetup) manualSetups++
            exchange(command).also { if (isSetup) header = null }
        }
    }

    /** Sets the header, unless it's set already, then sends, with no other caller in between. The header stays set afterwards. */
    fun request(header: String, hex: String): ElmReply {
        val setHeader = gate("ATSH$header")
        val command = gate(hex)
        return lock.withLock {
            if (setHeader != "ATSH${this.header}") setUp(setHeader)
            // Only an answer from the right ECU proves that the header is still there: the adapter may have restarted by itself.
            exchange(command, to = header).also { reply -> if (reply.lines.none { it.startsWith(answerId(header)) }) this.header = null }
        }
    }

    /**
     * The same, with the adapter told whose answer to wait for. Left alone, an ELM327 may only listen to 7E8 to 7EF, and an
     * ECU elsewhere looks silent. If the filter can't be taken back, the session ends.
     */
    fun requestFiltered(header: String, hex: String): ElmReply {
        val setups = listOf("ATSH$header", receiveFilter(header)).map(::gate)
        val command = gate(hex)
        val restore = gate("ATAR")
        return lock.withLock { undoing(listOf(restore)) { setups.forEach(::setUp); exchange(command, to = header) } }
    }

    private fun receiveFilter(header: String) = "ATCRA" + answerId(header)

    private fun answerId(header: String) = "%03X".format(header.toInt(16) + 8)

    private fun setUp(command: String) {
        val reply = exchange(command)
        if (!reply.isOk) throw IOException("$command answered ${reply.lines}")
    }

    /** Runs [restores] whatever happened in [block]. If one can't be confirmed, the session ends. */
    private fun <T> undoing(restores: List<String>, block: () -> T): T = try {
        block()
    } finally {
        if (!isClosed) {
            val restored = try { restores.all(::restore) } catch (_: IOException) { false }
            if (!restored) close()
        }
    }

    /**
     * Asks an ECU that shares header 750 with others, by its [subAddress], which has to be in the catalog. One step under the lock, and the
     * adapter never keeps the sub-address: if that can't be confirmed, the session ends.
     */
    fun requestBehind750(subAddress: String, hex: String): ElmReply {
        var reply: ElmReply? = null
        requestBehind750(subAddress, listOf(hex)) { reply = it }
        return reply!!
    }

    /**
     * The same for up to [MAX_BATCH] questions to one ECU, which pay for the setup once. [onReply] gets each answer as it comes, so the
     * caller knows how far it got if this throws. It runs under the lock, so it should only take notes.
     *
     * The next question goes out only after an answer from this very ECU. Anything else, even `NO DATA`, leaves open whether the adapter
     * still has its setup, so the batch ends there, and everything is taken back as always.
     */
    fun requestBehind750(subAddress: String, hexes: List<String>, onReply: (ElmReply) -> Unit) {
        val label = "REQX $subAddress ${hexes.joinToString(" ")}"
        if (subAddress !in subAddresses) refuse(label, "the sub-address must be one that the catalog has")
        if (hexes.size !in 1..MAX_BATCH) refuse(label, "a batch takes 1 to $MAX_BATCH requests")
        val commands = hexes.map { hex ->
            val command = gate(hex)
            if (command.startsWith("AT")) refuse(label, "only hex can go to an ECU")
            if (!fitsBehind750(subAddress, command)) refuse(label, "behind 750 it's 21xx, or to 2A and 40 also 22xxxx")
            command
        }
        val setups = listOf("ATSH750", receiveFilter("750"), "ATFCSH750", "ATFCSD${subAddress}300000", "ATFCSM1").map(::allowed)
        val address = allowed("ATCEA$subAddress")
        val restores = listOf(allowed("ATCEA"), gate("ATFCSM0"), gate("ATAR"), gate("ATSH7DF"))
        val ownAnswer = answerId("750") + subAddress
        lock.withLock {
            undoing(restores) {
                (setups + address).forEach(::setUp)
                for (command in commands) {
                    val reply = exchange(command, to = "750/$subAddress")
                    onReply(reply)
                    if (reply.timedOut || isClosed || reply.lines.none { it.startsWith(ownAnswer) }) break
                }
            }
        }
    }

    /**
     * Collects what the bus says under [canId] for [millis], sending nothing to the car. Holds the lock throughout, and
     * the adapter never stays listening or filtered: if that can't be confirmed, the session ends.
     */
    fun listen(canId: String, millis: Long): ListenReply {
        if (!CAN_ID.matches(canId)) refuse("LISTEN $canId", "the CAN ID must be three hex digits")
        return listen(listOf("ATCRA$canId"), null, millis)
    }

    /** The same for every ID that equals [id] in the bits set in [mask]. */
    fun listen(id: Int, mask: Int, millis: Long): ListenReply {
        if (id !in 0..0x7FF || mask !in 0..0x7FF) refuse("LISTEN $id/$mask", "the ID and the mask must fit in 11 bits")
        // ATAR alone should undo both. ATCRA is for a clone that disagrees.
        return listen(listOf("ATCF%03X".format(id), "ATCM%03X".format(mask)), "ATCRA", millis)
    }

    private fun listen(filters: List<String>, extraRestore: String?, millis: Long): ListenReply {
        if (millis !in 1..MAX_LISTEN_MS) refuse("LISTEN", "the time must be 1 to $MAX_LISTEN_MS ms")
        val silent = gate("ATCSM1")
        filters.forEach(::gate)
        extraRestore?.let(::gate)
        val restore = gate("ATAR")
        return lock.withLock {
            try {
                val reply = exchange(silent)
                // Some clones don't know the command. Silent is the ELM327's default anyway.
                if (!reply.isOk && (reply.timedOut || reply.lines != listOf("?"))) {
                    throw IOException("$silent answered ${reply.lines}")
                }
                filters.forEach(::setUp)
                monitor(millis)
            } finally {
                if (!isClosed) {
                    val restored = try {
                        extraRestore?.let(::exchange)
                        restore(restore)
                    } catch (_: IOException) {
                        false
                    }
                    if (!restored) close()
                }
            }
        }
    }

    /** Tries again, since an adapter that's still listening takes the first command as the signal to stop. */
    private fun restore(command: String): Boolean {
        repeat(MAX_STOP_TRIES) {
            val reply = exchange(command)
            if (reply.isOk) return true
            // The rest of an answer that came apart must not pass for the next one. With a line handler, a busy bus can't stretch it.
            if (!isClosed) readUntilPrompt(timeouts.strayMs, StringBuilder()) {}
        }
        return false
    }

    private fun monitor(millis: Long): ListenReply {
        if (isClosed) throw IOException("adapter disconnected")
        received.clear()
        onEvent(ElmEvent.Request(MONITOR))
        val start = System.nanoTime()
        val lines = mutableListOf<HeardLine>()
        var stopped = false
        try {
            write(MONITOR + "\r")
            val onLine = { text: String ->
                val clean = text.replace("SEARCHING...", "").trim()
                if (clean.isNotEmpty() && clean != MONITOR) {
                    lines += HeardLine((System.nanoTime() - start) / 1_000_000, clean, whole = !stopped)
                }
            }
            val pending = StringBuilder()
            // It stops by itself only with a word, like BUFFER FULL. A prompt without one belongs to the command before.
            while (!stopped) {
                if (!readUntilPrompt(millis - (System.nanoTime() - start) / 1_000_000, pending, onLine)) break
                // [pending] stays: the prompt may have landed in the middle of a frame.
                stopped = (lines.map { it.text } + pending.trim()).any { it.isNotEmpty() && !HEX.matches(it) }
            }
            if (!stopped) {
                stopped = true
                // Any character should stop it, but David's adapter ignores all except a CR. If it has stopped by itself this very
                // moment, the CR repeats ATMA instead, and [restore] ends that.
                var quiet = false
                var tries = 0
                while (!quiet && tries++ < MAX_STOP_TRIES) {
                    write("\r")
                    quiet = readUntilPrompt(timeouts.strayMs, pending, onLine)
                }
                if (!quiet) throw IOException("the adapter didn't stop listening")
            }
            onLine(pending.toString())
        } catch (e: Exception) { // Including an interrupt: no prompt seen, so it may still be listening.
            close()
            throw e
        }
        val took = (System.nanoTime() - start) / 1_000_000
        onEvent(ElmEvent.Response(ElmReply(MONITOR, lines.map { it.text }, timedOut = false, took)))
        return ListenReply(lines, lines.any { "BUFFER FULL" in it.text }, took)
    }

    fun awaitClosed() = closed.await()

    override fun close() {
        closed.countDown()
        received.offer(END)
    }

    private fun gate(raw: String): String {
        val command = allowed(raw)
        if (command == MONITOR) refuse(raw, "only listen() may use it")
        val isBehind750 = command.startsWith("ATCEA") || command == "ATSH750" || command.startsWith("ATFCSD") && !command.startsWith("ATFCSD30")
        if (isBehind750) refuse(raw, "only requestBehind750() may use it")
        return command
    }

    private fun allowed(raw: String): String = when (val result = CommandGate.check(raw)) {
        is GateResult.Allowed -> result.command
        is GateResult.Refused -> refuse(raw, result.reason)
    }

    private fun refuse(command: String, reason: String): Nothing {
        onEvent(ElmEvent.Refused(command, reason))
        throw CommandRefused(command, reason)
    }

    /** Without [to], nobody knows whose answer comes, so it counts as personal if anyone's to this command is. */
    private fun exchange(command: String, padded: Boolean = !command.startsWith("AT"), to: String? = null): ElmReply {
        if (isClosed) throw IOException("adapter disconnected")
        val isAt = command.startsWith("AT")
        if (!isAt && !formattingConfirmed) refuse(command, "send ATCAF1 first, the adapter was reset")
        if (command in resets) formattingConfirmed = false
        val known = header
        header = null // Until the reply is here and makes sense, whatever happens.

        received.clear()
        onEvent(ElmEvent.Request(command))
        val start = System.nanoTime()
        write((if (padded) padding else "") + command + "\r")
        var (text, complete) = readUntilPrompt(if (isAt) timeouts.atMs else timeouts.obdMs)
        // David's adapter sometimes sends a second prompt late. Every real answer has text, so a bare prompt belongs to the
        // command before. Taken as an answer, it would shift every later answer by one.
        var strays = 0
        while (complete && text.isBlank() && strays++ < MAX_STRAY_PROMPTS) {
            val next = readUntilPrompt(timeouts.strayMs)
            if (!next.second && next.first.isBlank()) break
            text = next.first
            complete = next.second
        }
        val isPersonal = if (to != null) "$to $command" in personal else personal.any { it.endsWith(" $command") }
        val reply = ElmReply(command, parse(command, text), !complete, (System.nanoTime() - start) / 1_000_000, isPersonal)
        onEvent(ElmEvent.Response(reply.copy(lines = reply.shownLines)))

        if (command == "ATCAF1" && reply.isOk) formattingConfirmed = true
        header = when {
            !complete || command in resets -> null
            command.startsWith("ATSH") -> command.drop(4).takeIf { reply.isOk }
            else -> known.takeIf { !isAt || reply.isOk }
        }
        if (!complete) resync()
        return reply
    }

    /**
     * A busy adapter treats the next character as an interrupt and swallows it, so `2141` could arrive as `141`. That's a
     * different command, which never passed the gate: an ELM327 takes the odd last digit for a number of answers, and service 14 clears fault
     * codes. So nothing goes to a busy adapter, and as a second lock spaces go ahead of every hex request ([PADDING]), to be lost first.
     * A lone space interrupts it harmlessly (idle adapters ignore spaces). No prompt after that means its state is unknown, so the session ends.
     */
    private fun resync() {
        if (isClosed) return
        write(" ")
        if (!readUntilPrompt(timeouts.resyncMs).second) close()
    }

    private fun write(text: String) {
        try {
            output.write(text.toByteArray(Charsets.US_ASCII))
            output.flush()
        } catch (e: IOException) {
            close()
            throw e
        }
    }

    /**
     * Returns the text and whether the prompt arrived. Only one after a line end counts, or with no text at all: a late one from the command
     * before can land in the middle of an answer, while the adapter is still busy. Throws if the connection drops.
     */
    private fun readUntilPrompt(timeoutMs: Long): Pair<String, Boolean> {
        val text = StringBuilder()
        val complete = readUntilPrompt(timeoutMs, text, onLine = null)
        return text.toString() to complete
    }

    /** Gathers into [pending], which [onLine] empties at every line end. Returns whether the prompt arrived. */
    private fun readUntilPrompt(timeoutMs: Long, pending: StringBuilder, onLine: ((String) -> Unit)?): Boolean {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        while (true) {
            // Checked here too, since poll() ignores the deadline while a busy bus keeps the queue full.
            val left = deadline - System.nanoTime()
            if (onLine != null && left <= 0) return false
            val byte = received.poll(left, TimeUnit.NANOSECONDS) ?: return false
            when {
                byte == END -> throw IOException("adapter disconnected")
                // A listening adapter may be cut off in the middle of a frame, and [monitor] checks for itself that it stopped.
                byte == '>'.code -> if (onLine != null || pending.isEmpty() || pending.last() in "\r\n") return true
                byte == 0 -> Unit // The ELM327 datasheet says to ignore stray NULs.
                onLine != null && (byte == '\r'.code || byte == '\n'.code) -> {
                    onLine(pending.toString())
                    pending.clear()
                }
                else -> pending.append(byte.toChar())
            }
        }
    }

    private fun readLoop() {
        val buffer = ByteArray(1024)
        try {
            while (!isClosed) {
                val count = input.read(buffer)
                if (count < 0) break
                for (i in 0 until count) received.put(buffer[i].toInt() and 0xFF)
            }
        } catch (_: IOException) {
            // Same as end of stream: the adapter is gone.
        } finally {
            close()
        }
    }

    companion object {
        private val SUB_ADDRESS = Regex("2A|[4-9A-F][0-9A-F]")
        private val SHORT_READ = Regex("21[0-9A-F]{2}")
        private val LONG_READ = Regex("22[0-9A-F]{4}")

        /** The second lock behind 750: [CommandGate] says what else a request could turn into. */
        fun fitsBehind750(subAddress: String, command: String) = SUB_ADDRESS.matches(subAddress) &&
            (SHORT_READ.matches(command) || subAddress in setOf("2A", "40") && LONG_READ.matches(command))

        /** Some more than the one character that an interrupted ELM327 swallows. It ignores spaces. */
        private const val PADDING = "    "

        private const val END = -1
        private const val MONITOR = "ATMA"
        const val MAX_BATCH = 4
        private const val MAX_LISTEN_MS = 30_000L
        private const val MAX_STRAY_PROMPTS = 3
        private const val MAX_STOP_TRIES = 3
        private val HEX = Regex("[0-9A-F ]+")
        private val CAN_ID = Regex("[0-9A-Fa-f]{3}")
        private val questions = setOf("ATI", "AT@1", "ATRV", "ATDP", "ATDPN")
        private val resets = setOf("ATZ", "ATWS", "ATD")

        private fun parse(command: String, text: String): List<String> {
            val lines = text.split('\r', '\n')
                .map { it.replace("SEARCHING...", "").trim() }
                .filter { it.isNotEmpty() }
            val echoed = lines.firstOrNull()?.replace(" ", "").equals(command, ignoreCase = true)
            return if (echoed) lines.drop(1) else lines
        }
    }
}
