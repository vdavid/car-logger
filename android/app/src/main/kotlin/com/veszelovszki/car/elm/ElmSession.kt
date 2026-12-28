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
data class ElmReply(val command: String, val lines: List<String>, val timedOut: Boolean, val millis: Long) {
    val isOk get() = !timedOut && lines.lastOrNull() == "OK"
}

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
)

/**
 * One conversation with an ELM327 over any pair of streams. Callers on any thread queue up on one fair lock, so
 * exactly one request is in flight. Closing the streams' owner (the socket) is the caller's job.
 */
class ElmSession(
    private val input: InputStream,
    private val output: OutputStream,
    private val timeouts: ElmTimeouts = ElmTimeouts(),
    private val onEvent: (ElmEvent) -> Unit = {},
) : Closeable {
    private val lock = ReentrantLock(true)
    private val received = LinkedBlockingQueue<Int>()
    private val closed = CountDownLatch(1)

    /** Hex is refused until the adapter confirms `ATCAF1`. [CommandGate] says why. */
    private var formattingConfirmed = false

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
        for (command in listOf("ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0")) {
            val reply = send(command)
            if (!reply.isOk) throw IOException("$command answered ${reply.lines}, timed out: ${reply.timedOut}")
        }
        reset.lines.lastOrNull() ?: "unknown"
    }

    /** Sends one command after the gate allows it. Throws [CommandRefused] or [IOException]. */
    fun send(raw: String): ElmReply {
        val command = gate(raw)
        return lock.withLock { exchange(command) }
    }

    /** Sets the header, then sends, with no other caller in between. The header stays set afterwards. */
    fun request(header: String, hex: String): ElmReply {
        val setHeader = gate("ATSH$header")
        val command = gate(hex)
        return lock.withLock {
            val reply = exchange(setHeader)
            if (!reply.isOk) throw IOException("$setHeader answered ${reply.lines}")
            exchange(command)
        }
    }

    fun awaitClosed() = closed.await()

    override fun close() {
        closed.countDown()
        received.offer(END)
    }

    private fun gate(raw: String): String = when (val result = CommandGate.check(raw)) {
        is GateResult.Allowed -> result.command
        is GateResult.Refused -> refuse(raw, result.reason)
    }

    private fun refuse(command: String, reason: String): Nothing {
        onEvent(ElmEvent.Refused(command, reason))
        throw CommandRefused(command, reason)
    }

    private fun exchange(command: String): ElmReply {
        if (isClosed) throw IOException("adapter disconnected")
        val isAt = command.startsWith("AT")
        if (!isAt && !formattingConfirmed) refuse(command, "send ATCAF1 first, the adapter was reset")
        if (command in resets) formattingConfirmed = false

        received.clear()
        onEvent(ElmEvent.Request(command))
        val start = System.nanoTime()
        write(command + "\r")
        val (text, complete) = readUntilPrompt(if (isAt) timeouts.atMs else timeouts.obdMs)
        val reply = ElmReply(command, parse(command, text), !complete, (System.nanoTime() - start) / 1_000_000)
        onEvent(ElmEvent.Response(reply))

        if (command == "ATCAF1" && reply.isOk) formattingConfirmed = true
        if (!complete) resync()
        return reply
    }

    /**
     * A busy adapter treats the next character as an interrupt and swallows it, so `2101` could arrive as `101`:
     * a different command that never passed the gate. A lone space interrupts it harmlessly (idle adapters ignore
     * spaces). No prompt after that means its state is unknown, so the session ends.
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

    /** Returns the text and whether the prompt arrived. Throws if the connection drops. */
    private fun readUntilPrompt(timeoutMs: Long): Pair<String, Boolean> {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        val text = StringBuilder()
        while (true) {
            val byte = received.poll(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)
                ?: return text.toString() to false
            when (byte) {
                END -> throw IOException("adapter disconnected")
                '>'.code -> return text.toString() to true
                0 -> Unit // The ELM327 datasheet says to ignore stray NULs.
                else -> text.append(byte.toChar())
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

    private companion object {
        const val END = -1
        val resets = setOf("ATZ", "ATWS", "ATD")

        fun parse(command: String, text: String): List<String> {
            val lines = text.split('\r', '\n')
                .map { it.replace("SEARCHING...", "").trim() }
                .filter { it.isNotEmpty() }
            val echoed = lines.firstOrNull()?.replace(" ", "").equals(command, ignoreCase = true)
            return if (echoed) lines.drop(1) else lines
        }
    }
}
