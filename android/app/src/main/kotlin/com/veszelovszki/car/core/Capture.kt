package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ListenReply
import java.io.IOException

/**
 * Listens to the car now and then, parked or not, to find the door and gear signals from everyday drives. [Poller] says when it
 * fits. After any trouble it stays off until the service starts again, so the live view never pays for it twice.
 */
class Capture(
    private val captures: CaptureLog,
    private val clock: Clock,
    private val isOn: () -> Boolean,
    private val note: (String) -> Unit,
    private val listenMs: Long = 400,
) {
    /** [size] IDs from [base] on, a power of two that [base] is a multiple of, as the adapter's mask needs it. */
    private data class Group(val base: Int, val size: Int)

    /** Groups that take turns. */
    private class Round(vararg groups: Group) {
        val groups = groups.toMutableList()
        var next = 0
    }

    /** Doors, tailgate, locks, belts, and lights are most likely all in here (docs/research/signals-and-controls.md). */
    private val body = Round(Group(0x600, 0x40))
    private val gear = Round(Group(0x127, 1))

    /** All the rest, for surprises. From 700 on it's the answers to our own questions, and a late one may be personal. */
    private val sweep = Round(*(0 until DIAGNOSTICS step SWEEP_SIZE).filter { it !in 0x600..0x63F }.map { Group(it, SWEEP_SIZE) }.toTypedArray())
        .apply { next = groups.indexOfFirst { it.base == captures.position }.coerceAtLeast(0) }
    private val turns = listOf(body, gear, body, sweep)
    private var turn = 0
    private var lastRun: Long? = null

    @Volatile var isOff = false
        private set

    fun isDue() = !isOff && isOn() && lastRun.let { it == null || clock.mono() - it >= EVERY_MS }

    /** One short listen. Throws only if it cost the connection. */
    fun listen(session: ElmSession) {
        lastRun = clock.mono()
        val round = turns[turn++ % turns.size]
        val group = round.groups[round.next]
        try {
            val reply = session.listen(group.base, ALL_IDS - group.size, listenMs)
            keep(reply, group)
            if (isOff) return
            if (reply.bufferFull) return split(round, group)
            round.next = (round.next + 1) % round.groups.size
            if (round === sweep) captures.position = round.groups[round.next].base
        } catch (e: IOException) {
            giveUp(e.message ?: "$e")
            if (session.isClosed) throw e
        }
    }

    fun giveUp(why: String) {
        isOff = true
        note("No more listening for the doors until the next start: $why")
    }

    /** Too much traffic for the adapter in here, so it's two groups from now on. */
    private fun split(round: Round, group: Group) {
        val half = group.size / 2
        round.groups[round.next] = Group(group.base, half)
        round.groups.add(round.next + 1, Group(group.base + half, half))
    }

    private fun keep(reply: ListenReply, group: Group) {
        // A mangled line can look like another ID, but not again and again.
        val strangers = reply.lines.count { line ->
            Decoder.frame(line)?.let { (id, _) -> id.toInt(16) !in group.base until group.base + group.size } == true
        }
        when {
            strangers > MAX_STRANGERS -> return giveUp("the adapter ignores the filter")
            reply.bufferFull && group.size == 1 -> return giveUp("the adapter's buffer was full of one ID")
            !reply.bufferFull && reply.millis < listenMs -> return giveUp("the adapter stopped with ${reply.lines.lastOrNull()?.text}")
        }
        captures.heard(clock.wall() - reply.millis, reply.lines)
    }

    private companion object {
        const val EVERY_MS = 3_000L
        const val ALL_IDS = 0x800
        const val DIAGNOSTICS = 0x700
        const val SWEEP_SIZE = 16
        const val MAX_STRANGERS = 2
    }
}
