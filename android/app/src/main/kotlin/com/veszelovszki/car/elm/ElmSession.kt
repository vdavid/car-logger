package com.veszelovszki.car.elm

import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread
import kotlin.concurrent.withLock

/** The adapter had to be brought back in step, or started again by itself, so its header or filter may be gone. Nothing went out. */
private class SetupLost : IOException("the adapter lost its setup before the question")

class CommandRefused(val command: String, reason: String) : Exception("refused: $reason")

/** [lines] are the adapter's lines as received, minus the echo, the prompt, and `SEARCHING...`. */
data class ElmReply(
    val command: String,
    val lines: List<String>,
    val timedOut: Boolean,
    val millis: Long,
    val isPersonal: Boolean = false,
    /** Of a hex request, so a [LateAnswer] can say that it belongs to this one. */
    val question: Long = 0,
    /** An earlier question that this could be the answer to just as well, by its [question]. */
    val maybeOf: Long? = null,
    /**
     * What may be shown and logged: the adapter's own words and the command's own answer. Of a personal answer only what surely says nothing: that
     * there was none, or a refusal. Right after a personal one, anything that could be its late rest counts as personal too.
     */
    val shownLines: List<String> = lines,
) {
    val isOk get() = !timedOut && lines.lastOrNull() == "OK"

    companion object {
        const val HIDDEN = "(personal, or someone else's, so it's only in the readings)"
        internal val harmless = setOf("NO DATA", "?", "OK", "STOPPED", "BUFFER FULL", "CAN ERROR", "UNABLE TO CONNECT")

        /** With or without a sub-address, and the padding that Toyota uses. */
        internal val refusal = Regex("7[0-9A-F]{2}([0-9A-F]{2})?037F2[12][0-9A-F]{2}(00)*")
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
 * How to talk to the adapter. All of it is safe, and which one it likes best is for the app to find out. Without [spaces], the rules of
 * [ElmSession.mayAsk] hold.
 */
data class Talk(
    val name: String,
    /** Before every request, also when it's set already. */
    val setsHeader: Boolean = true,
    /** Before every command. */
    val pauseMs: Long = 0,
    /** How long the adapter waits for the car, in its unit of 4 ms and in hex. Null leaves it to the adapter to adapt. */
    val waits: String? = null,
    val spaces: Boolean = true,
    /**
     * Every byte as in version 0.2, which worked best so far: the setup with a protocol search, then only `ATSH` and the request. So no spaces, and
     * nothing that needs a filter, a sub-address, or flow control. Getting back in step takes silence alone, which is fine for the few
     * requests that may go out without spaces.
     */
    val isBare: Boolean = false,
)

/** What may get an adapter to hear the car again that says `NO DATA` to everything. Cheap, and none of it reaches the car. */
enum class Cure(internal val command: String) {
    /** Sets the receive filter anew. */
    FILTER("ATCRA7E8"),

    /** Closes the protocol. The next request opens it again. */
    CLOSE("ATPC"),

    PROTOCOL("ATSP6"),
}

/** What the app learned about the adapter and has to remember for the next connection. */
class AdapterQuirks {
    /** How often in a row it hung on spaces ahead of a command. */
    @Volatile internal var spaceHangs = 0

    /** The same for [ElmSession.WIDE_PADDING]. */
    @Volatile internal var hungOnMany = false
}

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
    /**
     * Requests of services 21 and 22 by name, `7E0 2128`, whose answers may get into [onEvent]. Any other could identify the car or its
     * keys, and so could service 09.
     */
    private val plain: Set<String> = emptySet(),
    private val quirks: AdapterQuirks = AdapterQuirks(),
    private val sleep: (Long) -> Unit = Thread::sleep,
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

    @Volatile private var spacesWork = true
    private var spacesTried = true

    /** Whether [WIDE_PADDING] goes ahead of everything, also settings. */
    private var takesMany = false

    @Volatile var talk = Talk("the header every time")
        private set

    /** Whether [PADDING] goes ahead of every hex request. Not if the adapter showed that it can't take it. [resync] says why it's there. */
    val takesSpaces get() = spacesWork && talk.spaces

    /** Whether the adapter knows `ATTA`. Null until someone asked behind 750 since the last reset. */
    private var takesTester: Boolean? = null

    private var questionCount = 0L

    /** Those that got a `NO DATA`, since the last one that got an answer. */
    private var waiting = emptyList<Question>()
    private val late = ConcurrentLinkedQueue<LateAnswer>()

    /**
     * Whether a question that [waiting] doesn't have may still get an answer: from the last connection, from before a reset, or whatever else emptied it. Then of the next crowd of answers only
     * the last one counts, or an old speed would get a new question's time.
     */
    private var hasForgotten = true

    /** Rises whenever the adapter's header and filter may be gone. */
    private var upsets = 0

    /** Whether any speed came through on this connection, whoever asked, and however late. */
    @Volatile var hasHeardSpeed = false
        private set

    /** How many replies had a speed above 0 in them. */
    @Volatile var movingReplies = 0
        private set

    /** Whether the car surely stands. The airbag computer gets asked only then, whoever asks. The poller knows. */
    @Volatile var isParked: () -> Boolean = { false }

    /**
     * Something personal was asked, maybe on the last connection, and no clean answer from the car came since. So its rest may still come.
     * An `OK` or `NO DATA` says nothing about that: they're the adapter's own words.
     */
    private var tainted = true

    /** The last prompt came without an empty line ahead of it, so it may not have been the end. */
    private var weakPrompt = false

    /** Counts settings changed by hand since [initialize]. Not zero: the adapter isn't in its known state. */
    @Volatile var manualSetups = 0
        private set

    val isClosed get() = closed.count == 0L

    /** The connection went away by itself, so it says nothing about what was being asked. */
    @Volatile var isLost = false
        private set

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
        if (reset.lines.none { "ELM" in it }) throw IOException("ATZ answered ${reset.shownLines}, timed out: ${reset.timedOut}")
        for (command in listOf("ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", if (talk.isBare) "ATSP0" else CAR_PROTOCOL)) {
            val reply = send(command)
            if (!reply.isOk) throw IOException("$command answered ${reply.shownLines}, timed out: ${reply.timedOut}")
        }
        spacesTried = false
        if (talk.spaces) spacesWork = quirks.spaceHangs < MAX_SPACE_HANGS && trySpaces()
        if (talk.waits != null) setTiming()
        forget()
        manualSetups = 0
        "ELM" + reset.lines.last { "ELM" in it }.substringAfter("ELM")
    }

    /** From here on, the app talks like this. With [isFresh], from a reset on, like at the start of a connection. */
    fun use(talk: Talk, isFresh: Boolean = false): Unit = lock.withLock {
        val before = this.talk
        this.talk = talk
        if (isFresh || talk.isBare != before.isBare) {
            initialize()
            return
        }
        if (talk.waits != before.waits) setTiming()
        if (talk.spaces && !spacesTried) spacesWork = quirks.spaceHangs < MAX_SPACE_HANGS && trySpaces()
    }

    private fun setTiming() {
        setUp(if (talk.waits == null) "ATAT1" else "ATAT0")
        setUp("ATST${talk.waits ?: USUAL_WAIT}")
    }

    /** For an adapter that seems deaf. What's still in its queue may be lost. */
    fun cure(cure: Cure) = lock.withLock {
        if (talk.isBare) refuse(cure.command, NOT_BARE)
        header = null
        // The one that filters has to be taken back.
        if (cure == Cure.FILTER) undoing(listOf("ATAR")) { setUp(cure.command) } else setUp(cure.command)
    }

    /**
     * Lets the adapter look for the car's protocol, by asking for the speed, which takes six seconds if there's no answer. Then it's back to the one
     * this car has. For the case that everything else failed for long.
     */
    fun search(): ElmReply = lock.withLock {
        header = null
        try {
            withSetup { since ->
                setUp("ATSP0")
                setUp("ATSH$SPEED_HEADER")
                exchange("010D", SPEED_HEADER, since = since)
            }
        } finally {
            if (!isClosed && !talk.isBare) setUp(CAR_PROTOCOL)
        }
    }

    /** Nobody else gets to talk to the adapter in the meantime. */
    fun <T> exclusively(block: () -> T): T = lock.withLock(block)

    /** The answers that came too late for their question, the oldest first, each once. */
    fun takeLate(): List<LateAnswer> = generateSequence { late.poll() }.toList()

    /** What goes ahead of a command. The ways to talk without spaces mean all of them. */
    private fun padding(isAt: Boolean) = when {
        !talk.spaces -> ""
        takesMany -> WIDE_PADDING
        isAt || !spacesWork -> ""
        else -> PADDING
    }

    /** With a setting that's on anyway. Asking for the adapter's name looks more natural, but David's often goes deaf after that. */
    private fun trySpaces(): Boolean {
        spacesTried = true
        takesMany = false
        if (!quirks.hungOnMany) repeat(2) {
            val reply = exchange("ATH1", ahead = TRIAL_PADDING, isTrial = true)
            if (reply.timedOut) {
                // Whatever state it's in, a reset gets it out, like at the start of a connection. Then it's tried with fewer.
                quirks.hungOnMany = true
                initialize()
                return spacesWork
            }
            if (reply.isOk) {
                takesMany = true
                quirks.spaceHangs = 0
                return true
            }
        }
        repeat(2) {
            val reply = exchange("ATH1", ahead = PADDING)
            if (reply.timedOut) {
                quirks.spaceHangs++
                if (isClosed) throw IOException("the adapter hung on spaces ahead of a command")
                return false
            }
            if (reply.isOk) {
                quirks.spaceHangs = 0
                return true
            }
        }
        return false
    }

    /**
     * Without spaces ahead, only what stays harmless when its first characters get lost: `214X` could become service 14, and `0104`
     * service 04. That leaves the speed, rpm, and little else, and it's meant to.
     */
    fun mayAsk(hex: String): Boolean = takesSpaces || (1..hex.length - 2).all { lost ->
        val rest = hex.drop(lost)
        val service = rest.take(2)
        // With an odd number of digits, the last one is a count. So `10D` is a bare 10, which is too short to mean anything.
        service in HARMLESS_SERVICES || service[0] in "4567CDEF" || service == "10" && rest.length <= 3
    }

    /** The same for a request of the catalog, with how it would have to go out. */
    fun mayAsk(header: String, hex: String) = mayAsk(hex) && !(talk.isBare && !header.startsWith("7E"))

    /** Sends one command after the gate allows it. Throws [CommandRefused] or [IOException]. */
    fun send(raw: String): ElmReply {
        val command = gate(raw)
        if (command == "ATSH$AIRBAGS") refuse(raw, "only a request may use it")
        return lock.withLock {
            if (!command.startsWith("AT")) checkQuestion(raw, this.header, command)
            val isSetup = command.startsWith("AT") && command !in questions
            if (isSetup) manualSetups++
            exchange(command, to = header).also { if (isSetup) header = null }
        }
    }

    /** Sets the header, unless it's set already, then sends, with no other caller in between. The header stays set afterwards. */
    fun request(header: String, hex: String): ElmReply {
        val setHeader = gate("ATSH$header")
        val to = setHeader.drop(4)
        val command = gate(hex)
        checkQuestion("$header $hex", to, command)
        return lock.withLock {
            checkQuestion("$header $hex", to, command)
            withSetup { since ->
                if (talk.setsHeader || to != this.header) setUp(setHeader)
                checkParked("$header $hex", to, command)
                // Only an answer from the right ECU proves that the header is still there: the adapter may have restarted by itself.
                exchange(command, to, since = since).also { reply -> if (!hasAnswer(reply, answerId(to))) this.header = null }
            }
        }
    }

    /**
     * The same, with the adapter told whose answer to wait for. Left alone, an ELM327 may only listen to 7E8 to 7EF, and an
     * ECU elsewhere looks silent. If the filter can't be taken back, the session ends.
     */
    fun requestFiltered(header: String, hex: String): ElmReply {
        var reply: ElmReply? = null
        requestFiltered(header, listOf(hex)) { reply = it }
        return reply!!
    }

    /** The same for up to [MAX_BATCH] questions to that ECU, by the rules of the batches behind 750. */
    fun requestFiltered(header: String, hexes: List<String>, onReply: (ElmReply) -> Unit) {
        val label = "$header ${hexes.joinToString(" ")}"
        if (hexes.size !in 1..MAX_BATCH) refuse(label, "a batch takes 1 to $MAX_BATCH requests")
        val setHeader = gate("ATSH$header")
        val to = setHeader.drop(4)
        val setups = listOf(setHeader, gate(receiveFilter(to)))
        val commands = hexes.map(::gate)
        val restore = gate("ATAR")
        for (command in commands) checkQuestion(label, to, command, needsMore = true)
        lock.withLock {
            for (command in commands) checkQuestion(label, to, command, needsMore = true)
            withSetup { since ->
                undoing(listOf(restore)) {
                    setups.forEach(::setUp)
                    for ((i, command) in commands.withIndex()) {
                        checkParked(label, to, command)
                        val reply = askNext(i, command, to, since) ?: break
                        onReply(reply)
                        if (!proves(reply, answerId(to))) break
                    }
                }
            }
        }
    }

    /** Runs [ask] with the current [upsets], and once more if the setup got lost before the question could go out. */
    private fun <T> withSetup(ask: (since: Int) -> T): T = try {
        ask(upsets)
    } catch (e: SetupLost) {
        if (isClosed) throw e
        ask(upsets)
    }

    /** The question at place [i] of a batch. Null if the setup got lost after an earlier one, which ends the batch. */
    private fun askNext(i: Int, command: String, to: String, since: Int): ElmReply? = try {
        exchange(command, to, since = since)
    } catch (e: SetupLost) {
        if (i == 0) throw e else null
    }

    /** Whether the next question of a batch may go out: this very ECU answered, so the adapter still has its setup. */
    private fun proves(reply: ElmReply, prefix: String) = !reply.timedOut && !isClosed && !weakPrompt && hasAnswer(reply, prefix)

    /**
     * Beyond the gate, which doesn't know who gets asked. Without [to], or with 7DF, it's everyone, the airbag computer included. With [needsMore], the
     * request takes more setup than a header. Checked before the lock, so nothing hopeless waits for it, and again inside: meanwhile
     * someone may have changed how the app talks.
     */
    private fun checkQuestion(label: String, to: String?, command: String, needsMore: Boolean = false) {
        if (command.startsWith("AT")) refuse(label, "only hex can go to an ECU")
        if (needsMore && talk.isBare) refuse(label, NOT_BARE)
        if (!mayAsk(command)) refuse(label, "the adapter can't take spaces, and without its first characters this could do harm")
        checkParked(label, to, command)
    }

    /** Asked once more right before the question goes out: it may have waited for its turn, or for its setup, while the car set off. */
    private fun checkParked(label: String, to: String?, command: String) {
        val reachesAirbags = to == AIRBAGS || (to == null || to == EVERYONE) && command.take(2) in setOf("21", "22")
        if (reachesAirbags && !isParked()) refuse(label, "the airbag computer gets asked only while the car is parked")
    }

    private fun receiveFilter(header: String) = "ATCRA" + answerId(header)

    private fun answerId(header: String) = "%03X".format(header.toInt(16) + 8)

    /** Whether the ECU with this [prefix] gave its last word. After `7F .. 78`, "wait for it", the answer is still to come. */
    private fun hasAnswer(reply: ElmReply, prefix: String) =
        reply.lines.any { it.startsWith(prefix) && !PENDING.matches(it.drop(prefix.length)) }

    private fun setUp(command: String) {
        val reply = confirm(command)
        if (reply.timedOut || reply.lines != listOf("OK")) throw IOException("$command answered ${reply.shownLines}")
    }

    /** Asks a second time if something late came in place of the reply. [exchange] has the adapter in step again by then. */
    private fun confirm(command: String): ElmReply {
        val reply = exchange(command)
        return if (!reply.timedOut && hasStrays(reply)) exchange(command) else reply
    }

    /** Whether a reply to a setting has anything in it that belongs to an answer from the car. */
    private fun hasStrays(reply: ElmReply) = reply.lines.any {
        if (reply.command in questions) LONG_HEX.matches(it) else it !in ElmReply.harmless && !it.startsWith("ELM")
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

    /** The same for up to [MAX_BATCH] questions to one ECU. */
    fun requestBehind750(subAddress: String, hexes: List<String>, onReply: (ElmReply) -> Unit) =
        requestBehind750(hexes.map { subAddress to it }, onReply)

    /**
     * The same for up to [MAX_BATCH] questions, each with its sub-address, in one go: they pay for the setup once, and another sub-address changes only what
     * differs. [onReply] gets each answer as it comes, so the caller knows how far it got if this throws. It runs under the lock, so it should only take notes.
     *
     * The next question goes out only after an answer from the ECU that was asked. Anything else, even `NO DATA`, leaves open whether the adapter
     * still has its setup, so the batch ends there, and everything is taken back as always.
     */
    @JvmName("requestAllBehind750")
    fun requestBehind750(questions: List<Pair<String, String>>, onReply: (ElmReply) -> Unit) {
        val label = questions.groupBy({ it.first }, { it.second }).entries.joinToString { (subAddress, hexes) -> "REQX $subAddress ${hexes.joinToString(" ")}" }
        if (questions.any { it.first !in subAddresses }) refuse(label, "the sub-address must be one that the catalog has")
        if (questions.size !in 1..MAX_BATCH) refuse(label, "a batch takes 1 to $MAX_BATCH requests")
        val commands = questions.map { (subAddress, hex) ->
            val command = gate(hex)
            checkQuestion(label, "750/$subAddress", command, needsMore = true)
            if (!fitsBehind750(subAddress, command)) refuse(label, "behind 750 it's 21xx, or to 2A and 40 also 22xxxx")
            subAddress to command
        }
        val restores = listOf(gate("ATFCSM0"), gate("ATAR"), gate("ATSH7DF"))
        val setups = listOf("ATSH750", receiveFilter("750"), "ATFCSH750").map(::allowed)
        val leave = allowed("ATCEA")
        lock.withLock {
            for ((subAddress, command) in commands) checkQuestion(label, "750/$subAddress", command, needsMore = true)
            val hasTester = takesTester()
            withSetup { since ->
                // The sub-address goes last and is taken back first, so nothing else happens while it's on. That's the same between two of them.
                undoing(listOfNotNull(leave, if (hasTester) allowed(USUAL_TESTER) else null) + restores) {
                    setups.forEach(::setUp)
                    var current: String? = null
                    for ((i, question) in commands.withIndex()) {
                        val (subAddress, command) = question
                        if (subAddress != current) {
                            if (current != null) setUp(leave)
                            if (i > 0 && upsets != since) break
                            setUp(allowed("ATFCSD${subAddress}300000"))
                            if (current == null) setUp(allowed("ATFCSM1"))
                            if (hasTester) setUp(allowed("ATTA$subAddress"))
                            setUp(allowed("ATCEA$subAddress"))
                            current = subAddress
                        }
                        val reply = askNext(i, command, "750/$subAddress", since) ?: break
                        onReply(reply)
                        if (!proves(reply, answerId("750") + subAddress)) break
                    }
                }
            }
        }
    }

    /**
     * Tries it with the value it has anyway. An adapter that doesn't know the command couldn't take it back either, so it never gets another
     * one, and answers behind 750 may stay hidden there.
     */
    private fun takesTester(): Boolean = takesTester ?: run {
        val reply = confirm(allowed(USUAL_TESTER))
        if (isClosed) throw IOException("the adapter hung on $USUAL_TESTER")
        if (!reply.isOk && !reply.timedOut && reply.lines != listOf("?")) throw IOException("$USUAL_TESTER answered ${reply.shownLines}")
        (reply.lines == listOf("OK") && !reply.timedOut).also { takesTester = it }
    }

    /**
     * Collects what the bus says under [canId] for [millis], sending nothing to the car. Holds the lock throughout, and
     * the adapter never stays listening or filtered: if that can't be confirmed, the session ends.
     */
    fun listen(canId: String, millis: Long): ListenReply {
        if (!CAN_ID.matches(canId)) refuse("LISTEN $canId", "the CAN ID must be three hex digits")
        val id = canId.toInt(16)
        if (id > 0x7FF) refuse("LISTEN $canId", "the CAN ID must fit in 11 bits")
        if (Filter.isSafe(id)) return listen(listOf("ATCRA$canId"), null, millis)
        // This one could read as something else if its beginning got lost. So it listens to a few more, and keeps what was asked for.
        val filter = Filter.around(id, 0x7FF) ?: refuse("LISTEN $canId", "there's no harmless filter for it")
        val reply = listen(filter, millis)
        return reply.copy(lines = reply.lines.filter { !FRAME_START.containsMatchIn(it.text) || it.text.startsWith(canId, ignoreCase = true) })
    }

    /** The same for everything that [filter] lets through. */
    fun listen(filter: Filter, millis: Long) = listen(filter.id, filter.mask, millis)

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
                val reply = confirm(silent)
                // Some clones don't know the command. Silent is the ELM327's default anyway.
                if (!reply.isOk && (reply.timedOut || reply.lines != listOf("?"))) {
                    throw IOException("$silent answered ${reply.shownLines}")
                }
                filters.forEach(::setUp)
                monitor(millis)
            } finally {
                if (!isClosed) {
                    val restored = try {
                        extraRestore?.let { exchange(it, isLoose = true) }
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
            val reply = exchange(command, isLoose = true)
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
            write("${padding(isAt = true)}$MONITOR\r")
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
        onEvent(ElmEvent.Response(ElmReply(MONITOR, lines.map { if (it.text.startsWith("7") && it.text.length > 3) ElmReply.HIDDEN else it.text }, timedOut = false, took)))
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
        val isBehind750 = command.startsWith("ATCEA") || command.startsWith("ATTA") || command == "ATSH750" || command == "ATFCSH750" ||
            command.startsWith("ATFCSD") && command != "ATFCSD300000"
        if (isBehind750) refuse(raw, "only requestBehind750() may use it")
        return command
    }

    private fun allowed(raw: String): String = when (val result = CommandGate.check(raw, subAddresses)) {
        is GateResult.Allowed -> result.command
        is GateResult.Refused -> refuse(raw, result.reason)
    }

    private fun refuse(command: String, reason: String): Nothing {
        onEvent(ElmEvent.Refused(command, reason))
        throw CommandRefused(command, reason)
    }

    /**
     * [to] is the header, with its sub-address if there is one, or null if nobody knows. An [isLoose] one is there to get the adapter in
     * step, so it takes whatever comes. Any other makes sure of that first, when something came after the last prompt or in place of a reply.
     *
     * A question goes out only if there was no upset [since] its setup began: getting in step takes the filter off, and a restart also takes the header, so it'd go to everyone.
     */
    private fun exchange(
        command: String, to: String? = null, ahead: String = padding(command.startsWith("AT")), isLoose: Boolean = false,
        /** If it hangs, the caller resets the adapter. */
        isTrial: Boolean = false,
        since: Int = upsets,
    ): ElmReply {
        if (isClosed) throw IOException("adapter disconnected")
        val isAt = command.startsWith("AT")
        if (!isAt && !formattingConfirmed) refuse(command, "send ATCAF1 first, the adapter was reset")
        if (hasLateBytes() && !isLoose && command !in resets) settle()
        if (!isAt && upsets != since) throw SetupLost()
        if (command in resets) {
            formattingConfirmed = false
            takesTester = null
        }
        val known = header
        header = null // Until the reply is here and makes sense, whatever happens.

        if (talk.pauseMs > 0) sleep(talk.pauseMs)
        onEvent(ElmEvent.Request(command))
        val start = System.nanoTime()
        write("$ahead$command\r")
        val (text, complete) = readAnswer(command, if (isAt) timeouts.atMs else timeouts.obdMs)
        val said = parse(command, text)
        val asksPersonal = !isAt && isPersonal(command, to)
        val isClean = complete && isClean(command, to, said)
        val isPersonal = asksPersonal || tainted && !isClean
        val isCarsAnswer = !isAt && isClean && said.single() !in ElmReply.harmless
        tainted = asksPersonal || tainted && !isCarsAnswer
        val question = if (isAt) null else Question(++questionCount, to, command)
        val shown = shown(command, to, said, isPersonal)
        val all = ElmReply(command, shown, !complete, (System.nanoTime() - start) / 1_000_000, isPersonal, question?.id ?: 0)
        onEvent(ElmEvent.Response(all))
        said.mapNotNull { SPEED_ANSWER.find(it)?.groupValues?.get(1) }.takeIf { it.isNotEmpty() }?.let { speeds ->
            hasHeardSpeed = true
            if (speeds.any { it != "00" }) movingReplies++
        }
        val sorted = if (complete) LateAnswers.sort(waiting, question, said) else null
        val lines = sorted?.own ?: said
        val reply = all.copy(lines = lines, maybeOf = sorted?.maybeOf, shownLines = shown(command, to, lines, isPersonal))
        if (!hasForgotten) sorted?.late?.let(late::addAll)
        if (sorted?.hasOwn == true) hasForgotten = false
        if (!complete || command in resets || said.any { it.startsWith("ELM") }) upsets++
        when {
            command in resets -> forget()
            !complete -> forget(alsoThis = question != null)
            sorted != null -> waiting = if (question == null || sorted.hasOwn) sorted.waiting else sorted.waiting + question
            question != null -> if (said == NO_DATA) waiting += question else forget(alsoThis = true)
        }
        if (waiting.size > MAX_WAITING) {
            waiting = waiting.takeLast(MAX_WAITING)
            hasForgotten = true
        }

        if (command == "ATCAF1" && reply.isOk) formattingConfirmed = true
        header = when {
            !complete || command in resets -> null
            command.startsWith("ATSH") -> command.drop(4).takeIf { reply.isOk }
            else -> known.takeIf { !isAt || reply.isOk }
        }
        if (!complete) { if (!isTrial) resync() }
        else if (!isLoose && command !in resets && if (isAt) hasStrays(reply) else sorted == null && isForeign(command, to, lines)) settle()
        return reply
    }

    /** Nobody knows any more whose answers may still come: [hasForgotten]. [alsoThis] is the question just asked. */
    private fun forget(alsoThis: Boolean = false) {
        if (waiting.isNotEmpty() || alsoThis) hasForgotten = true
        waiting = emptyList()
    }

    /** [ElmReply.shownLines] says what that is. */
    private fun shown(command: String, to: String?, lines: List<String>, isPersonal: Boolean): List<String> {
        if (isPersonal) return lines.map { if (it in ElmReply.harmless || ElmReply.refusal.matches(it)) it else ElmReply.HIDDEN }
        if (command.startsWith("AT")) return lines.map {
            val isOwn = it in ElmReply.harmless || it.startsWith("ELM") || command in questions && !LONG_HEX.matches(it)
            if (isOwn) it else ElmReply.HIDDEN
        }
        val whose = if (to == null || to == EVERYONE) "7[0-9A-F]{2}" else prefix(to)
        val whole = Regex("($whose)(0[1-7]${echo(command)}|037F${command.take(2)})[0-9A-F]*")
        val first = Regex("($whose)1([0-9A-F]{3})${echo(command)}[0-9A-F]*")
        /** What the next frame of a long answer has to start with, and how many bytes are missing. */
        var next: String? = null
        var missing = 0
        return lines.map { line ->
            val start = first.matchEntire(line)
            val isNext = next != null && missing > 0 && line.startsWith(next!!)
            when {
                line in ElmReply.harmless -> line
                line.length > MAX_FRAME -> ElmReply.HIDDEN
                start != null -> line.also {
                    val who = start.groupValues[1]
                    missing = start.groupValues[2].toInt(16) - (line.length - who.length - 4) / 2
                    next = who + "21"
                }
                isNext -> line.also {
                    val who = next!!.dropLast(2)
                    missing -= (line.length - who.length - 2) / 2
                    next = who + "2%X".format((next!!.takeLast(1).toInt(16) + 1) % 16)
                }
                whole.matches(line) -> line
                else -> ElmReply.HIDDEN
            }
        }
    }

    private fun isPersonal(command: String, to: String?) = when (command.take(2)) {
        "09" -> true
        "21", "22" -> to == null || "$to $command" !in plain
        else -> false
    }

    /** Whether this can only be the reply to [command], with nothing of an earlier answer in it. */
    private fun isClean(command: String, to: String?, lines: List<String>): Boolean {
        val line = lines.singleOrNull() ?: return false
        if (line in ElmReply.harmless) return true
        if (command.startsWith("AT")) return IDENTITY.matches(line) || command == "ATRV" && VOLTAGE.matches(line)
        if (to == null || to == EVERYONE) return false
        return line.length <= MAX_FRAME && Regex("${prefix(to)}[0-9A-F]{2}${echo(command)}[0-9A-F]*").matches(line)
    }

    /** Whether the car said something, and it doesn't start as an answer to [command]. Then the real one may still be on its way. */
    private fun isForeign(command: String, to: String?, lines: List<String>): Boolean {
        val first = lines.firstOrNull { it !in ElmReply.harmless } ?: return false
        return to != null && to != EVERYONE && !Regex("${prefix(to)}(0[0-9A-F]|1[0-9A-F]{3})(${echo(command)}|7F${command.take(2)}).*").matches(first)
    }

    /** What every line of an answer starts with. */
    private fun prefix(to: String) = answerId(to.take(3)) + to.drop(4)
    private fun echo(command: String) = "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2)

    /** Takes what's in the queue right now, however fast a busy bus fills it. True if that's more than a late prompt. */
    private fun hasLateBytes(): Boolean {
        val late = ArrayList<Int>().also { received.drainTo(it) }
        if (END in late) throw IOException("adapter disconnected")
        return late.any { it != 0 && it.toChar() !in " \r\n>" }
    }

    /**
     * The adapter said something after its prompt, so nobody knows which reply belongs to what. Waits until it's quiet, then resets the receive
     * filter until its `OK` is all that comes. If that doesn't work out, the session ends. What's left of `ATAR` after a loss is no hex. A filter that
     * was on is gone then, so an answer to the question at hand may get missed, and that's all. Asking for the adapter's name would tell more, but
     * David's often goes deaf after that.
     */
    private fun settle() {
        header = null
        upsets++
        if (talk.isBare) {
            drain()
            forget(alsoThis = true) // Whatever came, nobody knows whose it was.
            return
        }
        repeat(MAX_STOP_TRIES) {
            drain()
            val reply = exchange("ATAR", isLoose = true)
            if (!reply.timedOut && !weakPrompt && reply.lines == listOf("OK")) {
                header = null
                forget(alsoThis = true)
                return
            }
        }
        close()
        throw IOException("the adapter got out of step")
    }

    private fun drain() {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeouts.resyncMs)
        while (System.nanoTime() < deadline) {
            val byte = received.poll(timeouts.strayMs, TimeUnit.MILLISECONDS) ?: return
            if (byte == END) throw IOException("adapter disconnected")
        }
    }

    /**
     * Returns the text and whether the prompt arrived. David's adapter sometimes sends a second prompt late, and it can land ahead of the next
     * answer or in the middle of it, while the adapter is still busy. So:
     * - One after an empty line is the end, since that's how an ELM327 ends every reply.
     * - Any other is the end only if silence follows. An adapter that leaves the line ends out still works that way, slowly.
     * - A bare one is never an answer, since every real answer has text. Taken as one, it would shift every later answer by one.
     */
    private fun readAnswer(command: String, timeoutMs: Long): Pair<String, Boolean> {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        val text = StringBuilder()
        var strays = 0
        var next: Int? = null
        weakPrompt = false
        while (true) {
            // Checked here too, since poll() ignores the deadline while a busy bus keeps the queue full.
            val left = deadline - System.nanoTime()
            if (left <= 0) return text.toString() to false
            val byte = next ?: received.poll(left, TimeUnit.NANOSECONDS) ?: return text.toString() to false
            next = null
            when (byte) {
                END -> throw IOException("adapter disconnected")
                0 -> Unit // The ELM327 datasheet says to ignore stray NULs.
                '>'.code -> {
                    val hasText = parse(command, text.toString()).isNotEmpty()
                    if (hasText && EMPTY_LINE_AT_END.containsMatchIn(text)) return text.toString() to true
                    // It's still looking for the protocol, so there's nothing to end.
                    if (!hasText && "SEARCHING" in text) continue
                    next = received.poll(timeouts.strayMs, TimeUnit.MILLISECONDS)
                    if (next == null || !hasText && ++strays > MAX_STRAY_PROMPTS) {
                        weakPrompt = true
                        return text.toString() to true
                    }
                }
                else -> text.append(byte.toChar())
            }
        }
    }

    /**
     * A busy adapter treats the next character as an interrupt and swallows it, so `2141` could arrive as `141`. That's a
     * different command, which never passed the gate: an ELM327 takes the odd last digit for a number of answers, and service 14 clears fault
     * codes. So nothing goes to a busy adapter, and as a second lock spaces go ahead ([WIDE_PADDING], or [PADDING] of hex requests alone), to be lost first.
     * A lone space interrupts it harmlessly (idle adapters ignore spaces). No prompt after that means its state is unknown, so the session ends.
     */
    private fun resync() {
        if (isClosed) return
        write(" ")
        if (!readUntilPrompt(timeouts.resyncMs, StringBuilder()) {}) close()
    }

    private fun write(text: String) {
        try {
            output.write(text.toByteArray(Charsets.US_ASCII))
            output.flush()
        } catch (e: IOException) {
            if (!isClosed) isLost = true
            close()
            throw e
        }
    }

    /** Gathers into [pending], which [onLine] empties at every line end. Returns whether a prompt arrived, wherever it lands. */
    private fun readUntilPrompt(timeoutMs: Long, pending: StringBuilder, onLine: (String) -> Unit): Boolean {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        while (true) {
            // Checked here too, since poll() ignores the deadline while a busy bus keeps the queue full.
            val left = deadline - System.nanoTime()
            if (left <= 0) return false
            val byte = received.poll(left, TimeUnit.NANOSECONDS) ?: return false
            when (byte) {
                END -> throw IOException("adapter disconnected")
                '>'.code -> return true
                0 -> Unit
                '\r'.code, '\n'.code -> {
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
            if (!isClosed) isLost = true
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

        /**
         * More than any command has characters ahead of digits that could be a service: `ATFCSD40300000` has eight. For an adapter that takes them, ahead of
         * settings too, since a setting that lost its beginning can be a request: `ATCF040`, `ATST32`.
         */
        private const val WIDE_PADDING = "            "

        /** With `ATH1`, as long as [WIDE_PADDING] with `ATFCSD40300000`. An adapter with room for less has to fail the trial, or it'd fail the settings. */
        private const val TRIAL_PADDING = "                      "

        /** CAN with 11 bits and 500 kbit/s. A search for it takes six seconds, and fails while the adapter is deaf. */
        private const val CAR_PROTOCOL = "ATSP6"
        private const val SPEED_HEADER = "7E0"
        private const val NOT_BARE = "version 0.2 didn't do this, and the app talks like it right now"

        /** How the adapter wakes up. */
        private const val USUAL_TESTER = "ATTAF1"

        /** The ELM327's own, 200 ms. */
        private const val USUAL_WAIT = "32"
        private val NO_DATA = listOf("NO DATA")

        /** Far more than its queue holds. Fewer could make an old answer look like a younger one's. */
        private const val MAX_WAITING = 64

        /** Two hangs, since one can be a hiccup. */
        private const val MAX_SPACE_HANGS = 2

        /** [CommandGate]'s services, and numbers that aren't one. */
        private val HARMLESS_SERVICES = setOf("01", "02", "03", "06", "07", "09", "0A", "21", "22", "00", "0B", "0C", "0D", "0E", "0F")

        private const val AIRBAGS = "780"

        private const val EVERYONE = LateAnswers.EVERYONE

        /** The ID and eight bytes. */
        private const val MAX_FRAME = 19
        private val PENDING = Regex("037F[0-9A-F]{2}78.*")
        private val SPEED_ANSWER = Regex("^7E803410D([0-9A-F]{2})")
        private val LONG_HEX = Regex("[0-9A-F ]{4,}")
        private val IDENTITY = Regex("ELM327 v[0-9.a-z]{1,6}")
        private val VOLTAGE = Regex("[0-9]{1,2}\\.[0-9]V")
        private val EMPTY_LINE_AT_END = Regex("(\r\n?|\n) *(\r\n?|\n)[\\s]*$")

        private const val END = -1
        private const val MONITOR = "ATMA"
        const val MAX_BATCH = 8
        private const val MAX_LISTEN_MS = 30_000L
        private const val MAX_STRAY_PROMPTS = 3
        private const val MAX_STOP_TRIES = 3
        private val HEX = Regex("[0-9A-F ]+")
        /** An ID and at least one byte. */
        private val FRAME_START = Regex("^[0-7][0-9A-F]{4}")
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
