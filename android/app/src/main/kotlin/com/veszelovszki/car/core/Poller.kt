package com.veszelovszki.car.core

import com.veszelovszki.car.elm.CommandRefused
import com.veszelovszki.car.elm.ElmReply
import com.veszelovszki.car.elm.ElmSession
import java.io.IOException

/** What the poller hears, on its own thread. `ts` is wall clock. */
interface PollerEvents {
    fun live(isLive: Boolean)
    fun answered(ts: Long)
    fun readings(ts: Long, tier: Tier, readings: List<Reading>)
    fun log(line: String)
}

/**
 * Asks the car for everything in the catalog over one adapter session. Speed goes first whenever it's due: its answers
 * say that the adapter is fine. The rest go by how many of their intervals they've waited, so a slow adapter slows every tier
 * alike and starves none.
 *
 * Candidates stay out of that. They get a slot of their own about every two seconds, right after a good speed answer, so
 * however many there are, they can't crowd out what works. Parked or driving makes no difference.
 */
class Poller(
    private val session: ElmSession,
    private val catalog: Catalog,
    private val clock: Clock,
    private val events: PollerEvents,
    private val capture: Capture? = null,
    private val candidates: Candidates = Candidates(),
    private val listenMs: Long = 300,
) {
    enum class End { ADAPTER_GONE, CAR_ASLEEP, STOPPED }

    private class Schedule {
        var lastRun: Long? = null
        var failures = 0

        /** The car knows this request, so a `NO DATA` is the adapter's fault. */
        var hasAnswered = false

        /** One failure can be a hiccup. Two in a row mean the car doesn't know the request. */
        val seemsUnsupported get() = failures >= 2
    }

    /** A missed question. With [silence], a candidate's: how the adapter put it. */
    private class Suspect(val request: Request, val silence: String?)

    private val everyday = catalog.requests.filter { !it.isSpeed && !it.isCandidate } + FaultCodes.requests
    private val untried = catalog.requests.filter { it.isCandidate }
    private val schedules = (catalog.requests + FaultCodes.requests).associateWith { Schedule() }

    /** Whether the car answers. Until it does, only the speed gets asked, and rarely: the adapter outlives the ignition. */
    private var live = false
    private var silentSince = clock.mono()
    private var lastHeard = 0L
    private var misses = 0

    /** Their misses count as failures if the car speaks up soon. In a longer silence they say nothing about the request. */
    private val suspects = mutableListOf<Suspect>()
    private var refusedSetups = 0
    private var moved = false

    /** Since when every speed was 0. Null while driving, and while nobody knows. */
    private var stillSince: Long? = null
    private var faultCodes = FaultCodes()

    private var lastCandidate = Long.MIN_VALUE / 2

    /** By key, so a signal that never makes sense doesn't flood the log. */
    private val lastDrops = mutableMapOf<String, String>()

    private var seenManualSetups = 0
    private var handsOffAt = 0L

    private var speedMisses = 0

    /** The speed hasn't answered since the last listen, so the adapter may still be filtering. */
    private var listenUnproven = false

    /** The same for a candidate. */
    private var unproven: Request? = null
    private var resetDue = false

    /** Reset because of a listen or a candidate. If the speed is back now, that was the reason. */
    private var blamesListen = false
    private var blamed: Request? = null

    /** Returns once the adapter is gone, [stop] says so, or the car was silent for long and nobody's [watching]. */
    fun run(stop: () -> Boolean, watching: () -> Boolean): End {
        events.live(false)
        try {
            while (true) {
                if (session.isClosed) return End.ADAPTER_GONE
                if (stop()) {
                    finish()
                    return End.STOPPED
                }
                if (!live && clock.mono() - silentSince >= ASLEEP_AFTER_MS && !watching()) return End.CAR_ASLEEP
                if (resetDue) {
                    resetDue = false
                    events.log("No speed since the last listen or candidate, resetting the adapter")
                    session.initialize()
                }
                if (capture != null && mayListen(capture)) {
                    listenUnproven = true
                    capture.listen(session)
                    continue
                }
                val next = next()
                if (next == null) clock.sleep(if (live) IDLE_MS else SILENT_IDLE_MS) else ask(next)
            }
        } catch (e: IOException) {
            events.log("Lost the adapter: ${e.message}")
            session.close()
            return End.ADAPTER_GONE
        }
    }

    /** Right after a good speed answer, so the next one isn't late. */
    private fun mayListen(capture: Capture): Boolean {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return false
        return live && speedMisses == 0 && session.manualSetups == 0 &&
            clock.mono() - lastSpeed <= FRESH_SPEED_MS && capture.isDue()
    }

    private fun speedAnswered(isData: Boolean) {
        if (isData) {
            speedMisses = 0
            listenUnproven = false
            unproven = null
            if (blamesListen) capture?.giveUp("the car went silent until the adapter was reset")
            blamesListen = false
            blamed?.let { record(it, Outcome.DISTURBED, "no speed until the adapter was reset") }
            blamed = null
        } else if (++speedMisses >= MISSES_UNTIL_RESET && (listenUnproven || unproven != null)) {
            blamesListen = listenUnproven
            blamed = unproven
            listenUnproven = false
            unproven = null
            resetDue = true
        }
    }

    /** The last look before a clean stop. */
    private fun finish() {
        if (!live) return
        ask(catalog.speed)
        for (request in catalog.requests) {
            if (request.tier == Tier.once && !schedules.getValue(request).seemsUnsupported && mayAsk(request)) ask(request)
        }
    }

    private fun next(): Request? {
        val now = clock.mono()
        val byHand = handsOn(now)
        val speedEvery = when {
            live -> catalog.speed.tier.intervalMs
            now - silentSince < EAGER_FOR_MS -> EAGER_PROBE_MS
            else -> LAZY_PROBE_MS
        }
        if (schedules.getValue(catalog.speed).lastRun.let { it == null || now - it >= speedEvery }) return catalog.speed
        if (!live || byHand) return null

        if (moved && stillSince.let { it != null && now - it >= STOPPED_AFTER_MS }) {
            // The best moment for the odometer: the car may be off soon.
            moved = false
            for ((request, schedule) in schedules) {
                if (request.tier == Tier.once && request !in FaultCodes.requests && !schedule.seemsUnsupported) schedule.lastRun = null
            }
        }
        return nextCandidate(now) ?: everyday
            .map { it to waited(it, now) }
            .filter { (_, waited) -> waited >= 1 }
            .maxByOrNull { (_, waited) -> waited }?.first
    }

    /** Those that never answered go first, the least tried ahead. They wait minutes between tries, so the others get their turns. */
    private fun nextCandidate(now: Long): Request? {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return null
        if (now - lastCandidate < CANDIDATE_EVERY_MS || speedMisses > 0 || now - lastSpeed > FRESH_SPEED_MS) return null
        val (proven, open) = untried.filter { mayAsk(it) && waited(it, now) >= 1 }.partition { isProven(it) }
        val next = open.minByOrNull { candidates.of(it).tries } ?: proven.maxByOrNull { waited(it, now) }
        if (next != null) lastCandidate = now
        return next
    }

    private fun isProven(request: Request) = candidates.of(request).verdict == Verdict.answers

    private fun mayAsk(request: Request) = !request.isCandidate || candidates.of(request).mayAsk(clock.wall())

    private fun record(request: Request, outcome: Outcome, raw: String) {
        if (request.isCandidate) candidates.record(request, outcome, moving = stillSince == null, raw, clock.wall())
    }

    /** In intervals. */
    private fun waited(request: Request, now: Long): Double {
        val schedule = schedules.getValue(request)
        val lastRun = schedule.lastRun ?: return Double.MAX_VALUE
        val base = when {
            request in FaultCodes.requests -> if (schedule.failures > 0) FAULT_CODES_RETRY_MS else FAULT_CODES_EVERY_MS
            request.isCandidate && !isProven(request) -> CANDIDATE_RETRY_MS
            else -> request.tier.intervalMs
        }
        val interval = (base shl (schedule.failures - 1).coerceIn(0, 20)).coerceAtMost(MAX_BACKOFF_MS)
        return (now - lastRun).toDouble() / interval
    }

    /**
     * Someone sets up the adapter by hand over the debug server. Leave it alone, apart from the speed, until a minute
     * after their last change, then bring it back to the known state.
     */
    private fun handsOn(now: Long): Boolean {
        val setups = session.manualSetups
        if (setups != seenManualSetups) {
            seenManualSetups = setups
            handsOffAt = now + HANDS_ON_MS
        }
        if (setups == 0) return false
        if (now < handsOffAt) return true
        events.log("Resetting the adapter after manual setup")
        session.initialize()
        return false
    }

    private fun ask(request: Request) {
        val schedule = schedules.getValue(request)
        schedule.lastRun = clock.mono()
        try {
            when (val ask = request.ask) {
                is Ask.Query -> query(request, ask, schedule)
                is Ask.Listen -> listen(request, ask, schedule)
            }
            refusedSetups = 0
        } catch (_: CommandRefused) {
            // The adapter was reset by hand. The next round sorts it out.
            if (request.isSpeed) missed(request)
        } catch (e: IOException) {
            // Not a word about the request yet, but on its account the adapter is in trouble.
            record(request, Outcome.DISTURBED, e.message ?: "$e")
            // The adapter answered a setup command with nonsense. A few in a row call for a fresh connection.
            if (session.isClosed || ++refusedSetups >= MAX_REFUSED_SETUPS) throw e
            events.log("$request: ${e.message}")
            if (request.isSpeed) missed(request)
        }
    }

    private fun send(ask: Ask.Query): ElmReply = when {
        ask.subAddress != null -> session.requestBehind750(ask.subAddress, ask.command)
        // The adapter listens to 7E8 to 7EF by itself.
        ask.header.startsWith("7E") -> session.request(ask.header, ask.command)
        else -> session.requestFiltered(ask.header, ask.command)
    }

    private fun query(request: Request, ask: Ask.Query, schedule: Schedule) {
        if (request.isCandidate) unproven = request
        var reply = send(ask)
        // David's adapter gives up on about 6% of the answers, too early. Asking again nearly always gets it. A candidate
        // waits for its next turn, since two in a row could make the speed late.
        val again = !request.isCandidate && (schedule.hasAnswered || request in FaultCodes.requests)
        if (live && again && Decoder.answer(ask, reply.lines) == Answer.Silence && !reply.timedOut) reply = send(ask)
        val raw = reply.lines.joinToString(" ")
        val ts = clock.wall()
        if (reply.timedOut) {
            events.log("$request timed out")
            if (request.isSpeed) speedAnswered(false)
            record(request, Outcome.DISTURBED, "timed out $raw")
            if (request in FaultCodes.requests) faults(ts, request, Answer.Silence)
            return missed(request)
        }
        val answer = Decoder.answer(ask, reply.lines)
        val spoke = Decoder.carSpoke(reply.lines)
        if (spoke) heard(ts) else missed(request, silence = raw.takeIf { answer == Answer.Silence })

        if (request.isSpeed) speedAnswered(answer is Answer.Data)
        if (request in FaultCodes.requests) faults(ts, request, answer)
        when (answer) {
            is Answer.Data -> {
                schedule.failures = 0
                schedule.hasAnswered = true
                record(request, Outcome.ANSWERED, raw)
                if (request in FaultCodes.requests) return
                val readings = decode(request, answer.bytes)
                if (request.isSpeed) speed(readings.singleOrNull()?.num)
                events.readings(ts, request.tier, readings)
            }
            is Answer.Broken -> {
                record(request, Outcome.ODD, raw)
                events.log("$request: ${answer.why}")
            }
            is Answer.Refused -> {
                record(request, if (answer.isFinal) Outcome.REFUSED else Outcome.ODD, raw)
                schedule.failures++
                if (schedule.failures == 2) events.log("$request is refused ($answer), asking less often")
            }
            Answer.Silence -> if (spoke) { // Only others did. Otherwise missed() took care of it.
                record(request, Outcome.SILENT, raw)
                schedule.failures++
            }
        }
    }

    private fun faults(ts: Long, request: Request, answer: Answer) {
        val codes = faultCodes.heard(request, answer)
        if (codes != null) events.readings(ts, Tier.once, listOf(Reading(FAULT_CODES, text = codes)))
        val missing = faultCodes.missing
        if (lastDrops.put(FAULT_CODES, missing.orEmpty()).orEmpty() != missing.orEmpty() && missing != null) {
            events.log("Fault codes stay unknown: $missing")
        }
    }

    private fun listen(request: Request, ask: Ask.Listen, schedule: Schedule) {
        val reply = session.listen(ask.canId, listenMs)
        val ts = clock.wall()
        if (reply.bufferFull) events.log("$request: the adapter's buffer was full")
        val data = Decoder.broadcast(ask.canId, reply.lines)
        if (data == null) {
            schedule.failures++
            return
        }
        schedule.failures = 0
        events.readings(ts, request.tier, decode(request, data))
    }

    private fun decode(request: Request, data: ByteArray): List<Reading> = request.signals.mapNotNull { signal ->
        when (val decoded = Decoder.value(signal, data)) {
            is Decoded.Value -> decoded.reading
            is Decoded.Dropped -> {
                if (lastDrops.put(signal.key, decoded.why) != decoded.why) events.log("Dropped ${signal.key}: ${decoded.why}")
                null
            }
        }
    }

    private fun speed(kmh: Double?) {
        if (kmh == null) return
        if (kmh > 0) moved = true
        stillSince = if (kmh > 0) null else stillSince ?: clock.mono()
    }

    private fun heard(ts: Long) {
        if (misses < MISSES_UNTIL_SILENT) for (suspect in suspects) {
            schedules.getValue(suspect.request).failures++
            suspect.silence?.let { record(suspect.request, Outcome.SILENT, it) }
        }
        suspects.clear()
        misses = 0
        lastHeard = clock.mono()
        if (!live) {
            live = true
            faultCodes = FaultCodes()
            for ((request, schedule) in schedules) {
                schedule.failures = 0
                if (!request.isSpeed) schedule.lastRun = null
            }
            events.live(true)
        }
        events.answered(ts)
    }

    private fun missed(request: Request, silence: String? = null) {
        if (!live) return
        misses++
        suspects += Suspect(request, silence)
        if (misses < MISSES_UNTIL_SILENT || clock.mono() - lastHeard < SILENT_AFTER_MS) return
        live = false
        blamesListen = false // The car is off.
        blamed = null
        stillSince = null
        suspects.clear()
        silentSince = clock.mono()
        events.live(false)
    }

    private companion object {
        const val FAULT_CODES = "fault_codes"
        const val FAULT_CODES_EVERY_MS = 600_000L
        const val FAULT_CODES_RETRY_MS = 60_000L
        /** After every second speed, so about every two seconds. At exactly 2,000, half of them would slip to the third. */
        const val CANDIDATE_EVERY_MS = 1_500L
        const val CANDIDATE_RETRY_MS = 120_000L
        const val STOPPED_AFTER_MS = 10_000L
        const val IDLE_MS = 50L
        const val SILENT_IDLE_MS = 500L

        /** Counts from the question. A listen and its setup take under a second, and the next speed is due after one. */
        const val FRESH_SPEED_MS = 600L

        /** Each one is two questions, and David's adapter never drops this many in a row by itself. */
        const val MISSES_UNTIL_RESET = 3
        const val EAGER_PROBE_MS = 5_000L
        const val EAGER_FOR_MS = 120_000L
        const val LAZY_PROBE_MS = 20_000L
        /** The car counts as off after this many misses in a row, over at least this long. */
        const val MISSES_UNTIL_SILENT = 3
        const val SILENT_AFTER_MS = 8_000L
        /** Then the adapter gets let go, for the sake of both batteries. */
        const val ASLEEP_AFTER_MS = 600_000L
        const val MAX_BACKOFF_MS = 600_000L
        const val HANDS_ON_MS = 60_000L
        const val MAX_REFUSED_SETUPS = 3
    }
}
