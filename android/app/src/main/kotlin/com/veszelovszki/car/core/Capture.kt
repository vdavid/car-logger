package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.Filter
import com.veszelovszki.car.elm.ListenReply
import java.io.IOException

/**
 * Listens to the car now and then: for road signs while it moves, and to find the door and gear signals from everyday drives. [Poller] says when it
 * fits. After any trouble it stays off until the service starts again or someone asks for it, so the live view never pays for it twice. A lost
 * connection is no trouble of its own.
 */
class Capture(
    private val captures: CaptureLog,
    private val clock: Clock,
    private val isOn: () -> Boolean,
    private val note: (String) -> Unit,
    private val listenMs: Long = 400,
    private val isMoving: () -> Boolean = { false },
    /** What the camera and the radar say, with the wall clock. */
    private val onReadings: (ts: Long, List<Reading>) -> Unit = { _, _ -> },
) {
    /** What starts at [base]. The filter may let some more through: [Filter] says why, and it's welcome. */
    private class Group(val base: Int, val filter: Filter) {
        constructor(base: Int, size: Int) : this(base, Filter.ofGroup(base, size)!!)
    }

    /** Groups that take turns. */
    private class Round(vararg groups: Group) {
        val groups = groups.toMutableList()
        var next = 0
    }

    /** Rounds that take turns. Null hands the turn to [others]. */
    private class Turns(vararg val rounds: Round?) {
        private var turn = 0
        fun next() = rounds[turn++ % rounds.size]
    }

    /** Doors, tailgate, locks, belts, and lights are most likely all in here (docs/research/signals-and-controls.md). */
    private val body = Round(Group(0x600, 0x40))
    private val gear = Round(Group(0x127, 1))

    /** All the rest, for surprises. From 700 on it's the answers to our own questions, and a late one may be personal. */
    private val sweep = Round(*(0 until DIAGNOSTICS step SWEEP_SIZE).filter { it !in 0x600..0x63F }.map { Group(it, SWEEP_SIZE) }.toTypedArray())
        .apply { next = groups.indexOfFirst { it.base == captures.position }.coerceAtLeast(0) }
    /** 0x489 to 0x48B. They come once a second, so a short listen hears them less than every other time. */
    private val signs = Round(Group(0x488, 4))

    /** 0x411 and 0x412. */
    private val lanes = Round(Group(0x410, 4))
    private val lead = Round(Group(0x2E6, 1))

    /** Doors and gear matter while standing, and signs on the way. A turn costs the same either way. */
    private val standing = Turns(body, gear, body, sweep)
    private val others = Turns(lead, body, gear, sweep)
    private val moving = Turns(signs, signs, signs, lanes, signs, signs, signs, null)

    private var lastRun: Long? = null

    /** Behind some cars' gateway there's nothing to hear at all, and then the questions can use the time. One frame settles that there is. */
    private var hasHeard = false
    private var unheard = 0

    @Volatile var isOff = false
        private set

    /** Connections in a row that ended while listening, with the adapter still there. */
    private var hangs = 0

    /** Connections in a row that ended close to a listen, whatever the reason. */
    private var losses = 0

    /** Nothing happened to the connection since the last listen. */
    private var isFine = false

    /** Someone switched it on, or there's another adapter, so what went wrong before doesn't count. From any thread. */
    fun startOver() {
        isOff = false
        startsOver = true
    }
    @Volatile private var startsOver = false

    fun isDue() = !isOff && isOn() && lastRun.let { it == null || clock.mono() - it >= if (!hasHeard && unheard >= QUIET_AFTER) QUIET_EVERY_MS else EVERY_MS }

    /** One short listen. Throws only if it cost the connection. */
    fun listen(session: ElmSession) {
        lastRun = clock.mono()
        if (startsOver) {
            startsOver = false
            hangs = 0
            losses = 0
            unheard = 0
        }
        if (isFine) losses = 0
        isFine = false
        val round = (if (isMoving()) moving else standing).next() ?: others.next()!!
        val group = round.groups[round.next]
        try {
            val reply = session.listen(group.filter, listenMs)
            isFine = true
            hangs = 0
            keep(reply, group)
            if (isOff) return
            if (reply.bufferFull) return split(round, group)
            round.next = (round.next + 1) % round.groups.size
            if (round === sweep) captures.position = round.groups[round.next].base
        } catch (e: IOException) {
            // Bluetooth that fades away looks like an adapter that hangs, before Android notices. So that takes two in a row.
            if (session.isLost || session.isClosed && ++hangs < MAX_HANGS) throw e
            giveUp(e.message ?: "$e")
            if (session.isClosed) throw e
        }
    }

    /**
     * The connection is gone. If that keeps happening [isNear] a listen, the listening is most likely the reason, and then the live view matters more. One that ends at any other
     * time says nothing.
     */
    fun disconnected(isNear: Boolean) {
        if (!isNear) return
        isFine = false
        if (++losses >= MAX_LOSSES && !isOff) giveUp("the connection dropped $MAX_LOSSES times in a row close to a listen")
    }

    fun giveUp(why: String) {
        isOff = true
        note("No more listening for the doors until the next start, or until it's switched on again: $why")
    }

    /** Too much traffic for the adapter in here, so it's two groups from now on. */
    private fun split(round: Round, group: Group) {
        val halves = group.filter.halves()
        if (halves != null) {
            round.groups[round.next] = Group(group.base, halves.first)
            round.groups.add(round.next + 1, Group(group.base, halves.second))
            return
        }
        if (round.groups.size == 1) return giveUp("the adapter's buffer was full, and there's no smaller filter")
        note("Too much traffic around %03X, so it's left out".format(group.base))
        round.groups.removeAt(round.next)
        round.next %= round.groups.size
    }

    private fun keep(reply: ListenReply, group: Group) {
        // A mangled line can look like another ID, but not again and again.
        val strangers = reply.lines.count { line ->
            Decoder.frame(line)?.let { (id, _) -> id.toInt(16) !in group.filter } == true
        }
        when {
            strangers > MAX_STRANGERS -> return giveUp("the adapter ignores the filter")
            reply.bufferFull && group.filter.size == 1 -> return giveUp("the adapter's buffer was full of one ID")
            !reply.bufferFull && reply.millis < listenMs -> return giveUp("the adapter stopped with ${reply.lines.lastOrNull()?.text}")
        }
        if (reply.lines.any { Decoder.frame(it) != null }) hasHeard = true
        if (!hasHeard && ++unheard == QUIET_AFTER) note("Nothing to hear from the car by itself, listening less often")
        captures.heard(clock.wall() - reply.millis, reply.lines)
        val readings = Broadcasts.readings(reply.lines)
        if (readings.isNotEmpty()) onReadings(clock.wall(), readings)
    }

    private companion object {
        const val EVERY_MS = 3_000L
        const val MAX_HANGS = 2
        const val MAX_LOSSES = 3

        /** Every group had a few turns by then. */
        const val QUIET_AFTER = 60
        const val QUIET_EVERY_MS = 30_000L
        const val DIAGNOSTICS = Filter.DIAGNOSTICS
        const val SWEEP_SIZE = 16
        const val MAX_STRANGERS = 2
    }
}
