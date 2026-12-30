package com.veszelovszki.car.core

/**
 * Whether `ATRV`, the adapter's own voltmeter, may be used on this adapter. David's first one often went deaf after `ATI`, and nobody knows whether another does after
 * this. So each adapter has to show it once, and the answer is kept: [saved] is what [save] got last, and null for an adapter nobody knows.
 *
 * - The car answers the question right after it: it's fine, for good.
 * - Nothing answers, and the first question after a reset gets an answer: `ATRV` made it go quiet, so it's never sent again.
 * - It never comes back from it, the prompt or the whole connection: the same, also if the app didn't live to see it.
 * - Nothing answers after a reset either: the car is off, and that says nothing yet.
 *
 * A known good one may still hang on it later, or lose the connection. Each time costs seconds, so the third time ends it, over all connections. [FORGIVEN_AFTER] good ones in a row clear that.
 */
class AdapterVoltage(saved: String? = null, private val log: (String) -> Unit = {}, private val save: (String?) -> Unit = {}) {
    private enum class Verdict { UNKNOWN, FINE, BAD }

    private var verdict = when (saved) {
        null -> Verdict.UNKNOWN
        else -> if (saved.startsWith(FINE)) Verdict.FINE else Verdict.BAD // "asking" is bad too: it was sent, and nothing came after it.
    }

    /** How often a good one hung, saved as `fine 2`. */
    private var strikes = saved?.removePrefix(FINE)?.trim()?.toIntOrNull() ?: 0
    private var goodInARow = 0
    private var sentAt: Long? = null
    private var hasReset = false
    private var lastReset: Long? = null

    /** The car answered right after it, so it may go out while the car is on too. */
    val isProven get() = verdict == Verdict.FINE

    val mayAsk get() = verdict != Verdict.BAD

    /** Right before it goes out. */
    fun asking() {
        if (verdict == Verdict.UNKNOWN) save("asking")
    }

    /** Something came back, or at least the prompt. */
    fun returned(now: Long) {
        if (verdict == Verdict.FINE && ++goodInARow == FORGIVEN_AFTER && strikes > 0) {
            strikes = 0
            save(FINE)
        }
        if (verdict != Verdict.UNKNOWN) return
        save(null)
        sentAt = now
        hasReset = false
    }

    /** The adapter hung on it, or the connection ended. */
    fun lost() {
        goodInARow = 0
        val isOver = verdict == Verdict.UNKNOWN || verdict == Verdict.FINE && ++strikes >= MAX_STRIKES
        if (isOver) decide(Verdict.BAD, "The adapter didn't come back from measuring the voltage, so it isn't asked for that any more")
        else if (verdict == Verdict.FINE) save("$FINE $strikes")
    }

    /** The car answered in time. */
    fun carAnswered() {
        if (verdict != Verdict.UNKNOWN || sentAt == null) return
        if (hasReset) decide(Verdict.BAD, "The adapter went quiet after measuring the voltage, and a reset helped. It isn't asked for that any more")
        else decide(Verdict.FINE, "The adapter can measure the voltage and still hears the car")
    }

    /** The car didn't answer. Returns whether a reset has to show why. Not at every turn, since most likely the car is off. */
    fun carWasSilent(now: Long): Boolean {
        if (verdict != Verdict.UNKNOWN || sentAt == null) return false
        if (hasReset) { // Not even right after it, so it's the car, and a later answer proves nothing.
            sentAt = null
            return false
        }
        if (lastReset?.let { now - it < RESET_EVERY_MS } == true) return false
        lastReset = now
        return true
    }

    /** The adapter was reset, whatever for. */
    fun wasReset() {
        hasReset = true
    }

    /** Another adapter, or another way to ask. */
    fun startOver() {
        verdict = Verdict.UNKNOWN
        strikes = 0
        goodInARow = 0
        sentAt = null
        hasReset = false
        lastReset = null
        save(null)
    }

    private fun decide(verdict: Verdict, why: String) {
        this.verdict = verdict
        save(if (verdict == Verdict.FINE) FINE else "bad")
        log(why)
    }

    private companion object {
        const val FINE = "fine"
        const val RESET_EVERY_MS = 60_000L
        const val MAX_STRIKES = 3
        const val FORGIVEN_AFTER = 20
    }
}
