package com.veszelovszki.car.core

/**
 * Whether `ATRV`, the adapter's own voltmeter, may be used on this adapter. David's first one often went deaf after `ATI`, and nobody knows whether another does after
 * this. So each adapter has to show it once, and the answer is kept: [saved] is what [save] got last, and null for an adapter nobody knows.
 *
 * - The car answers the question right after it: it's fine, for good.
 * - Nothing answers, and the first question after a reset gets an answer: `ATRV` made it go quiet, so it's never sent again.
 * - It never comes back from it, the prompt or the whole connection: the same, also if the app didn't live to see it.
 * - Nothing answers after a reset either: the car is off, and that says nothing yet.
 */
class AdapterVoltage(saved: String? = null, private val log: (String) -> Unit = {}, private val save: (String?) -> Unit = {}) {
    private enum class Verdict { UNKNOWN, FINE, BAD }

    private var verdict = when (saved) {
        "fine" -> Verdict.FINE
        null -> Verdict.UNKNOWN
        else -> Verdict.BAD // "asking" too: it was sent, and nothing came after it.
    }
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
        if (verdict != Verdict.UNKNOWN) return
        save(null)
        sentAt = now
        hasReset = false
    }

    /** The adapter hung on it, or the connection ended. */
    fun lost() {
        if (verdict == Verdict.UNKNOWN) decide(Verdict.BAD, "The adapter didn't come back from measuring the voltage, so it isn't asked for that any more")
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
        sentAt = null
        hasReset = false
        lastReset = null
        save(null)
    }

    private fun decide(verdict: Verdict, why: String) {
        this.verdict = verdict
        save(if (verdict == Verdict.FINE) "fine" else "bad")
        log(why)
    }

    private companion object {
        const val RESET_EVERY_MS = 60_000L
    }
}
