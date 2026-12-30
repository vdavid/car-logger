package com.veszelovszki.car.core

import android.database.SQLException
import java.util.TimeZone

enum class Outcome {
    ANSWERED,

    /** The ECU said that it doesn't know the request. */
    REFUSED, SILENT,

    /** Something came that says neither yes nor no. */
    ODD,

    /** The adapter hung, dropped the connection, refused the setup, or couldn't hear the speed any more. */
    DISTURBED,
}

@Suppress("EnumEntryName") // The debug server's words.
enum class Verdict { open, answers, refused, silent, disturbs }

/** What came of one `candidate` request so far, over all drives. Days are local ones, counted from 1970. */
data class Trial(
    val request: String,
    val answeredStill: Int = 0,
    val answeredMoving: Int = 0,
    val refused: Int = 0,
    val silent: Int = 0,
    val silentDays: Int = 0,
    val odd: Int = 0,
    val disturbed: Int = 0,
    val disturbedDays: Int = 0,
    val lastSilentDay: Long? = null,
    val lastDisturbedDay: Long? = null,
    val lastAt: Long = 0,
    val lastRaw: String = "",
) {
    /** Whether the ECU ever said anything to it, even no. */
    val hasSpoken get() = answeredStill + answeredMoving + refused + odd > 0
    val tries get() = answeredStill + answeredMoving + refused + silent + odd + disturbed

    /**
     * David's adapter drops about 6% of the answers, some in a row, so silence takes [SILENT_TRIES] over [SILENT_DAYS] days.
     * A refusal is the ECU's own word. The second one is for the frame that got mangled into one.
     */
    val verdict get() = when {
        answeredStill + answeredMoving > 0 -> Verdict.answers
        refused >= 2 -> Verdict.refused
        disturbedDays >= DISTURBED_DAYS -> Verdict.disturbs
        silent >= SILENT_TRIES && silentDays >= SILENT_DAYS -> Verdict.silent
        else -> Verdict.open
    }

    fun mayAsk(now: Long): Boolean = when {
        lastDisturbedDay == day(now) -> false
        verdict == Verdict.refused || verdict == Verdict.disturbs -> false
        verdict == Verdict.silent -> now - lastAt !in 0 until WEEK_MS
        else -> true
    }

    fun after(outcome: Outcome, moving: Boolean, raw: String, now: Long): Trial {
        val day = day(now)
        val next = copy(lastAt = now, lastRaw = raw.take(MAX_RAW))
        return when (outcome) {
            Outcome.ANSWERED -> if (moving) next.copy(answeredMoving = answeredMoving + 1) else next.copy(answeredStill = answeredStill + 1)
            Outcome.REFUSED -> next.copy(refused = refused + 1)
            Outcome.ODD -> next.copy(odd = odd + 1)
            Outcome.SILENT -> next.copy(
                silent = silent + 1, silentDays = silentDays + if (lastSilentDay == day) 0 else 1, lastSilentDay = day,
            )
            Outcome.DISTURBED -> next.copy(
                disturbed = disturbed + 1, disturbedDays = disturbedDays + if (lastDisturbedDay == day) 0 else 1, lastDisturbedDay = day,
            )
        }
    }

    /**
     * What it still says once there's another adapter: that the car answers it, or refuses it. Silence and trouble may have been the old one's.
     */
    fun withoutAdapter(): Trial {
        val kept = Trial(request, answeredStill, answeredMoving, refused)
        return if (kept.tries == 0) kept else kept.copy(lastAt = lastAt, lastRaw = lastRaw)
    }

    companion object {
        const val SILENT_TRIES = 6
        const val SILENT_DAYS = 3
        const val DISTURBED_DAYS = 3
        private const val WEEK_MS = 7 * 24 * 60 * 60_000L
        private const val MAX_RAW = 300
        private fun day(now: Long) = Math.floorDiv(now + TimeZone.getDefault().getOffset(now), 24 * 60 * 60_000L)
    }
}

/** Remembers how every `candidate` did. [save] gets each change, and a full disk only costs the memory of it. */
class Candidates(
    known: List<Trial> = emptyList(),
    private val log: (String) -> Unit = {},
    private val save: (Trial) -> Unit = {},
    private val saveAll: (List<Trial>) -> Unit = { it.forEach(save) },
) {
    private val trials = known.associateByTo(HashMap()) { it.request }

    @Synchronized
    fun of(request: Request): Trial = "$request".let { trials[it] ?: Trial(it) }

    /** How often in a row a request disturbed the adapter, in this run of the app. */
    private val disturbances = HashMap<String, Int>()

    /**
     * Whether it may be asked now. One that disturbed the adapter rests for the day. But one that [isNeeded] and has answered before gets
     * another try after five, ten, and twenty minutes, since David's adapter now and then hangs for no reason. After the fourth time in a
     * row, it rests for the day too.
     */
    @Synchronized
    fun mayAsk(request: Request, now: Long, isNeeded: Boolean = false): Boolean {
        val trial = of(request)
        if (!isNeeded || trial.verdict != Verdict.answers || trial.mayAsk(now)) return trial.mayAsk(now)
        val times = disturbances[trial.request] ?: 1 // From before the app started.
        return times == 0 || times <= RETRIES && now - trial.lastAt !in 0 until (RETRY_MS shl (times - 1))
    }

    @Synchronized
    fun record(request: Request, outcome: Outcome, moving: Boolean, raw: String, now: Long) {
        val before = of(request)
        val after = before.after(outcome, moving, raw, now)
        trials[after.request] = after
        if (outcome == Outcome.ANSWERED) disturbances[after.request] = 0
        if (outcome == Outcome.DISTURBED) disturbances.merge(after.request, 1, Int::plus)
        if (after.verdict != before.verdict) log("Candidate $request: ${after.verdict}, last $raw")
        try {
            save(after)
        } catch (e: SQLException) {
            log("Couldn't store how $request did: ${e.message}")
        }
    }

    /** For another adapter: whatever never answered nor refused gets asked again. False if it couldn't be stored, and then nothing changed. */
    @Synchronized
    fun startOver(): Boolean {
        val fresh = trials.values.map { it.withoutAdapter() }
        try {
            saveAll(fresh)
        } catch (e: SQLException) {
            log("Couldn't start over with the candidates: ${e.message}")
            return false
        }
        fresh.associateByTo(trials) { it.request }
        disturbances.clear()
        return true
    }

    private companion object {
        const val RETRIES = 3
        const val RETRY_MS = 5 * 60_000L
    }
}
