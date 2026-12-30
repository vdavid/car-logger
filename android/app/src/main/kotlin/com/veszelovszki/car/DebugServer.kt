package com.veszelovszki.car

import com.veszelovszki.car.core.CaptureLog
import com.veszelovszki.car.core.Discovery
import com.veszelovszki.car.core.Lab
import com.veszelovszki.car.core.PhoneClock
import com.veszelovszki.car.elm.CommandGate
import com.veszelovszki.car.elm.CommandRefused
import com.veszelovszki.car.elm.ElmReply
import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.GateResult
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.concurrent.Semaphore
import kotlin.concurrent.thread

/**
 * `RAW` hex goes to the header of the last `RAW ATSH…`, or to 7DF: the poller changes the adapter's header all the time.
 * `CANDIDATES` says how every untried request did so far. `REQX <sub-address> <hex>` asks an ECU behind 750 that the catalog has.
 * `DISCOVERY` prints the last session in Discovery mode: marks, raw answers, and a summary per step. `DISCOVERY SUMMARY` leaves the answers out, and `DISCOVERY ALL` has every session.
 * `RECONNECT` does what the app's button does: a new Bluetooth connection, a reset adapter, and a question to the car. `STATUS` says how it goes.
 * `LAB` tries every way to talk to the adapter in up to two minutes, while the car is parked, and prints a table: [Lab]. `LAB PARKED` takes your word for
 * that, as long as no speed came through at all.
 * An answer that could identify the car or its keys comes only with `SHOW` in front: `SHOW REQ 7E0 0902`. It never gets into the logs. That's
 * service 09, and whatever of 21 and 22 the catalog doesn't list as harmless. The airbag computer, 780, gets asked only while the car is parked.
 *
 * Line protocol on loopback. Data lines start with `< ` (`STATUS` sends bare JSON), and every answer ends with a
 * line that is `OK` or starts with `ERR `. Any app on the phone can reach loopback, hence the token.
 */
class DebugServer(
    private val token: String,
    private val journal: Journal,
    private val port: Int = 27418,
    /** Starts over from Bluetooth on, like the page's button. */
    private val onReconnect: () -> Unit,
) : Closeable {
    private val server = ServerSocket()
    private var rawHeader = FUNCTIONAL
    private val slots = Semaphore(4)

    fun start() {
        thread(name = "debug-server", isDaemon = true) {
            try {
                server.reuseAddress = true
                server.bind(InetSocketAddress(InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)), port))
                AppState.log("Debug server on 127.0.0.1:$port")
                while (true) accept(server.accept())
            } catch (e: IOException) {
                if (!server.isClosed) AppState.log("Debug server stopped: ${e.message}")
            }
        }
    }

    override fun close() = server.close()

    private fun accept(client: Socket) {
        if (!slots.tryAcquire()) return client.close()
        thread(name = "debug-client", isDaemon = true) {
            try {
                client.use(::serve)
            } catch (_: IOException) {
                // The client left.
            } finally {
                slots.release()
            }
        }
    }

    private fun serve(client: Socket) {
        val input = client.getInputStream().buffered()
        val output = client.getOutputStream()
        fun answer(vararg lines: String) {
            output.write(lines.joinToString("") { it + "\n" }.toByteArray())
            output.flush()
        }

        client.soTimeout = 10_000
        val auth = readLine(input) ?: return
        if (!MessageDigest.isEqual(auth.toByteArray(), "AUTH $token".toByteArray())) return answer("ERR auth")
        client.soTimeout = 0
        answer("OK")

        while (true) {
            val typed = readLine(input) ?: return
            val show = typed.startsWith("SHOW ", ignoreCase = true)
            val line = if (show) typed.drop(5) else typed
            val command = line.substringBefore(' ').uppercase()
            val argument = line.substringAfter(' ', "")
            when (command) {
                "STATUS" -> answer(status(), "OK")
                "STATE" -> answer(AppState.toJson(System.currentTimeMillis()), "OK")
                "LOG" -> answer(*AppState.lastLines(200).map { "< $it" }.toTypedArray(), "OK")
                "JOURNAL" -> answer(*journal(argument))
                "CAPTURES" -> answer(*captures(argument))
                "CAPTURE" -> answer(*if (argument.trim().uppercase() == "SUMMARY") captureSummary() else arrayOf("ERR usage: CAPTURE SUMMARY"))
                "CANDIDATES" -> answer(*candidates())
                "DISCOVERY" -> answer(*discoveries(argument.trim().uppercase()))
                "RAW" -> answer(*ask(show) { raw(it, argument) })
                "REQ" -> answer(*ask(show) { it.request(argument.substringBefore(' '), argument.substringAfter(' ', "")) })
                "REQX" -> answer(*ask(show) { it.requestBehind750(argument.substringBefore(' '), argument.substringAfter(' ', "")) })
                "LISTEN" -> answer(*listen(argument))
                "RECONNECT" -> {
                    onReconnect()
                    answer("OK")
                }
                "LAB" -> lab(argument.trim().uppercase() == "PARKED") { answer(it) }
                "QUIT" -> return answer("OK")
                else -> answer("ERR unknown command")
            }
        }
    }

    private fun raw(session: ElmSession, argument: String): ElmReply {
        val allowed = CommandGate.check(argument) as? GateResult.Allowed ?: return session.send(argument) // Refuses it.
        val command = allowed.command
        if (!command.startsWith("AT")) return session.request(rawHeader, command)
        val reply = session.send(command)
        if (command.startsWith("ATSH") && reply.isOk) rawHeader = command.drop(4)
        if (command in setOf("ATZ", "ATWS", "ATD")) rawHeader = FUNCTIONAL
        return reply
    }

    private fun ask(show: Boolean, block: (ElmSession) -> ElmReply): Array<String> {
        val session = AppState.session ?: return arrayOf("ERR not connected: ${AppState.status}")
        return try {
            val reply = block(session)
            ((if (show) reply.lines else reply.shownLines).map { "< $it" } + if (reply.timedOut) "ERR timeout" else "OK").toTypedArray()
        } catch (e: CommandRefused) {
            arrayOf("ERR ${e.message}")
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        } catch (e: RuntimeException) { // A bug here must not take the app down on the road.
            arrayOf("ERR ${e.javaClass.simpleName}")
        }
    }

    /** Everything said to and by the adapter, the poller's traffic included. */
    private fun journal(argument: String): Array<String> {
        val count = argument.trim().toIntOrNull()?.takeIf { it in 1..MAX_JOURNAL_LINES }
            ?: return arrayOf("ERR usage: JOURNAL <1 to $MAX_JOURNAL_LINES>")
        return try {
            (journal.tail(count).map { "< $it" } + "OK").toTypedArray()
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        }
    }

    /** What the car broadcast, see [CaptureLog]. */
    private fun captures(argument: String): Array<String> {
        val captures = AppState.captures ?: return arrayOf("ERR not open yet")
        val count = argument.trim().toIntOrNull()?.takeIf { it in 1..MAX_JOURNAL_LINES }
            ?: return arrayOf("ERR usage: CAPTURES <1 to $MAX_JOURNAL_LINES>")
        return try {
            (captures.tail(count).map { "< $it" } + "OK").toTypedArray()
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        }
    }

    private fun captureSummary(): Array<String> {
        val captures = AppState.captures ?: return arrayOf("ERR not open yet")
        return try {
            (captures.summary().map { "< $it" } + "OK").toTypedArray()
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        }
    }

    private fun discoveries(argument: String): Array<String> {
        val log = AppState.discoveries ?: return arrayOf("ERR not open yet")
        if (argument !in setOf("", "SUMMARY", "ALL")) return arrayOf("ERR usage: DISCOVERY [SUMMARY or ALL]")
        return try {
            val all = buildList { log.forEach(::add) }
            val lines = if (argument == "ALL") all else Discovery.lastSession(all)
            (lines.filter { argument != "SUMMARY" || !it.startsWith("{\"kind\":\"answer\"") }.map { "< $it" } + "OK").toTypedArray()
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        }
    }

    /** One line per `candidate` in the catalog. "Still" and "moving" say what the car did when it answered. */
    private fun candidates(): Array<String> {
        val catalog = AppState.catalog
        val candidates = AppState.candidates
        if (catalog == null || candidates == null) return arrayOf("ERR not open yet")
        return (catalog.requests.filter { it.isCandidate }.map { request ->
            val trial = candidates.of(request)
            val last = if (trial.tries == 0) "never asked" else {
                "last ${Instant.ofEpochMilli(trial.lastAt).truncatedTo(ChronoUnit.SECONDS)} ${trial.lastRaw}"
            }
            "< $request ${trial.verdict}: answered ${trial.answeredStill} still ${trial.answeredMoving} moving, " +
                "refused ${trial.refused}, silent ${trial.silent} on ${trial.silentDays} days, odd ${trial.odd}, " +
                "disturbed ${trial.disturbed}, $last"
        } + "OK").toTypedArray()
    }

    /** Prints as it goes, since it takes up to two minutes. */
    private fun lab(saysParked: Boolean, answer: (String) -> Unit) {
        val session = AppState.session ?: return answer("ERR not connected: ${AppState.status}")
        val tuner = AppState.tuner ?: return answer("ERR not open yet")
        val problem = try {
            Lab(session, tuner, PhoneClock) {
                AppState.log("Lab: $it")
                answer("< $it")
            }.run(saysParked)
        } catch (e: CommandRefused) {
            e.message
        } catch (e: IOException) {
            e.message ?: "$e"
        } catch (e: RuntimeException) { // A bug here must not take the app down.
            e.javaClass.simpleName
        }
        answer(if (problem == null) "OK" else "ERR $problem")
    }

    /** Each line is `< <ms since the start> <what the adapter printed>`. */
    private fun listen(argument: String): Array<String> {
        val session = AppState.session ?: return arrayOf("ERR not connected: ${AppState.status}")
        val millis = argument.substringAfter(' ', "").toLongOrNull()
            ?: return arrayOf("ERR usage: LISTEN <3 hex digits> <ms>")
        return try {
            val reply = session.listen(argument.substringBefore(' '), millis)
            val end = if (reply.bufferFull) "ERR buffer full after ${reply.millis} ms, frames are missing" else "OK"
            (reply.lines.map { "< ${it.offsetMs} ${it.text}" } + end).toTypedArray()
        } catch (e: CommandRefused) {
            arrayOf("ERR ${e.message}")
        } catch (e: IOException) {
            arrayOf("ERR ${e.message}")
        }
    }

    private fun status() = Json.obj(
        "status" to AppState.status,
        "ready" to (AppState.session != null),
        "adapter" to AppState.adapter,
        "version" to BuildConfig.VERSION_NAME,
    )

    /** Splits on LF only and drops one CR before it, so any other CR reaches the gate and gets refused there. */
    private fun readLine(input: InputStream): String? {
        val line = StringBuilder()
        while (true) {
            val byte = input.read()
            if (byte < 0) return null
            if (byte == '\n'.code) return line.toString().removeSuffix("\r")
            if (line.length == 1024) throw IOException("line too long")
            line.append(byte.toChar())
        }
    }

    private companion object {
        const val MAX_JOURNAL_LINES = 2_000

        /** Every ECU listens to it. */
        const val FUNCTIONAL = "7DF"
    }
}
