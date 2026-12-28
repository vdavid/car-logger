package com.veszelovszki.car.core

import com.veszelovszki.car.elm.CommandRefused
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
 * Asks the car for everything in the catalog over one adapter session. Speed goes first whenever it's due, since
 * [MotionRule] lives on it. The rest go by how many of their intervals they've waited, so a slow adapter slows every tier
 * alike and starves none.
 */
class Poller(
    private val session: ElmSession,
    private val catalog: Catalog,
    private val motion: MotionRule,
    private val clock: Clock,
    private val events: PollerEvents,
    private val capture: Capture? = null,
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

    private val schedules = catalog.requests.associateWith { Schedule() }

    /** Whether the car answers. Until it does, only the speed gets asked, and rarely: the adapter outlives the ignition. */
    private var live = false
    private var silentSince = clock.mono()
    private var lastHeard = 0L
    private var misses = 0

    /** Whose misses count as failures if the car speaks up soon. In a longer silence they say nothing about the request. */
    private val suspects = mutableListOf<Schedule>()
    private var refusedSetups = 0
    private var moved = false

    /** By key, so a signal that never makes sense doesn't flood the log. */
    private val lastDrops = mutableMapOf<String, String>()

    private var seenManualSetups = 0
    private var handsOffAt = 0L

    private var speedMisses = 0

    /** The speed hasn't answered since the last listen, so the adapter may still be filtering. */
    private var listenUnproven = false
    private var resetDue = false

    /** Reset because of a listen. If the speed is back now, the listen was the reason. */
    private var blamesListen = false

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
                    events.log("No speed since the last listen, resetting the adapter")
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
        } finally {
            motion.speedLost()
        }
    }

    /** Right after a good speed answer, so the next one isn't late. */
    private fun mayListen(capture: Capture): Boolean {
        val lastSpeed = schedules.getValue(catalog.speed).lastRun ?: return false
        return live && speedMisses == 0 && motion.isParked() && session.manualSetups == 0 &&
            clock.mono() - lastSpeed <= FRESH_SPEED_MS && capture.isDue()
    }

    private fun speedAnswered(isData: Boolean) {
        if (isData) {
            speedMisses = 0
            listenUnproven = false
            if (blamesListen) capture?.giveUp("the car went silent until the adapter was reset")
            blamesListen = false
        } else if (++speedMisses >= MISSES_UNTIL_RESET && listenUnproven) {
            listenUnproven = false
            blamesListen = true
            resetDue = true
        }
    }

    /** The last look before a clean stop. */
    private fun finish() {
        if (!live) return
        ask(catalog.speed)
        for (request in catalog.requests) {
            if (request.tier == Tier.once && !schedules.getValue(request).seemsUnsupported && allowed(request)) ask(request)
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

        if (moved && motion.isParked()) {
            // The best moment for an odometer that may only be read while parked: the car may be off soon.
            moved = false
            for ((request, schedule) in schedules) {
                if (request.tier == Tier.once && !schedule.seemsUnsupported) schedule.lastRun = null
            }
        }
        return catalog.requests
            .filter { !it.isSpeed && allowed(it) }
            .map { it to waited(it, now) }
            .filter { (_, waited) -> waited >= 1 }
            .maxByOrNull { (_, waited) -> waited }?.first
    }

    /** In intervals. */
    private fun waited(request: Request, now: Long): Double {
        val schedule = schedules.getValue(request)
        val lastRun = schedule.lastRun ?: return Double.MAX_VALUE
        val base = request.tier.intervalMs
        val interval = (base shl (schedule.failures - 1).coerceIn(0, 20)).coerceAtMost(MAX_BACKOFF_MS)
        return (now - lastRun).toDouble() / interval
    }

    private fun allowed(request: Request) = request.status != Status.candidate || motion.isParked()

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
            // The car started moving, or the adapter was reset by hand. The next round sorts it out.
            if (request.isSpeed) missed(schedule)
        } catch (e: IOException) {
            // The adapter answered a setup command with nonsense. A few in a row call for a fresh connection.
            if (session.isClosed || ++refusedSetups >= MAX_REFUSED_SETUPS) throw e
            events.log("$request: ${e.message}")
            if (request.isSpeed) missed(schedule)
        }
    }

    private fun query(request: Request, ask: Ask.Query, schedule: Schedule) {
        var reply = session.request(ask.header, ask.command)
        // David's adapter gives up on about 6% of the answers, too early. Asking again nearly always gets it.
        if (live && schedule.hasAnswered && Decoder.answer(ask, reply.lines) == Answer.Silence && !reply.timedOut) {
            reply = session.request(ask.header, ask.command)
        }
        val ts = clock.wall()
        if (reply.timedOut) {
            events.log("$request timed out")
            if (request.isSpeed) {
                motion.speedLost()
                speedAnswered(false)
            }
            return missed(schedule)
        }
        if (Decoder.carSpoke(reply.lines)) heard(ts) else missed(schedule)

        val answer = Decoder.answer(ask, reply.lines)
        if (request.isSpeed) {
            if (answer !is Answer.Data) motion.speedLost()
            speedAnswered(answer is Answer.Data)
        }
        when (answer) {
            is Answer.Data -> {
                schedule.failures = 0
                schedule.hasAnswered = true
                val readings = decode(request, answer.bytes)
                if (request.isSpeed) speed(readings.singleOrNull()?.num)
                events.readings(ts, request.tier, readings)
            }
            is Answer.Broken -> events.log("$request: ${answer.why}")
            is Answer.Refused -> {
                schedule.failures++
                if (schedule.failures == 2) events.log("$request is refused ($answer), asking less often")
            }
            Answer.Silence -> Unit // missed() took care of it.
        }
    }

    private fun listen(request: Request, ask: Ask.Listen, schedule: Schedule) {
        val reply = session.listen(ask.canId, LISTEN_MS)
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
        if (kmh == null) return motion.speedLost()
        if (kmh > 0) moved = true
        motion.speedRead(kmh)
    }

    private fun heard(ts: Long) {
        if (misses < MISSES_UNTIL_SILENT) suspects.forEach { it.failures++ }
        suspects.clear()
        misses = 0
        lastHeard = clock.mono()
        if (!live) {
            live = true
            for ((request, schedule) in schedules) {
                schedule.failures = 0
                if (!request.isSpeed) schedule.lastRun = null
            }
            events.live(true)
        }
        events.answered(ts)
    }

    private fun missed(schedule: Schedule) {
        if (!live) return
        misses++
        suspects += schedule
        if (misses < MISSES_UNTIL_SILENT || clock.mono() - lastHeard < SILENT_AFTER_MS) return
        live = false
        blamesListen = false // The car is off.
        suspects.clear()
        silentSince = clock.mono()
        motion.speedLost()
        events.live(false)
    }

    private companion object {
        const val IDLE_MS = 50L
        const val SILENT_IDLE_MS = 500L
        const val LISTEN_MS = 300L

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
