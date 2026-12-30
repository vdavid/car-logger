package com.veszelovszki.car.core

import com.veszelovszki.car.elm.Cure
import com.veszelovszki.car.elm.Talk
import org.json.JSONException
import org.json.JSONObject

/** How questions did that the car is known to answer. Everything else says nothing about the adapter. */
class Score {
    var asked = 0
        private set
    var inTime = 0
        private set
    var late = 0
        private set
    var ms = 0L
        private set

    fun asked(took: Long, isInTime: Boolean) {
        asked++
        ms += took
        if (isInTime) inTime++
    }

    fun late() {
        late++
    }

    val hits get() = if (asked == 0) 0.0 else inTime.toDouble() / asked

    /** Answers per second of asking. A late one is worth half: it's a value, but an old one. */
    fun rate() = if (ms == 0L) 0.0 else (inTime + late / 2.0) * 1_000 / ms

    override fun toString() = "%d of %d in time, %d late, %.1f a second".format(java.util.Locale.ROOT, inTime, asked, late, rate())
}

/**
 * With an adapter that loses next to nothing, [LEAN] gets a try, and stays if that one loses as little: it sets the header only for another ECU, which saves a command
 * for most questions. David's first adapter went deaf without the header, so if that starts here too, the old way is back for good.
 *
 * Finds out by itself how David's adapter likes to be talked to. The first way that works well stays. If none does, each gets its minute, and
 * the best one stays, also for the next drives. If that one gets much worse later, it starts over. The same for what helps when the adapter is deaf.
 */
class Tuner(saved: String? = null, private val log: (String) -> Unit = {}, private val save: (String) -> Unit = {}) {
    private val scores = TALKS.associateWithTo(LinkedHashMap()) { Score() }
    private val cures = Cure.entries.associateWithTo(LinkedHashMap()) { Tries() }
    private var recent = Score()

    /** What the chosen one reached when it was chosen. Null while trying. */
    private var expected: Double? = null

    /** How [LEAN] does on an adapter that loses nothing. [Tuner] may also end up with it for a bad one, and that's another matter. */
    @Suppress("EnumEntryName") // The file's words.
    private enum class Lean { open, trying, works, fails }
    private var lean = Lean.open

    @Volatile var talk = TALKS.first()
        private set

    private class Tries(var worked: Double = 0.0, var tried: Double = 0.0) {
        val share get() = (worked + 1) / (tried + 2)
    }

    init {
        try {
            saved?.ifEmpty { null }?.let(::JSONObject)?.let { json ->
                TALKS.find { it.name == json.getString("talk") }?.let {
                    talk = it
                    expected = json.getDouble("rate")
                }
                lean = Lean.entries.find { it.name == json.optString("lean") && it != Lean.trying } ?: Lean.open
                for ((cure, tries) in cures) json.optJSONArray(cure.name)?.let {
                    tries.worked = it.getDouble(0)
                    tries.tried = it.getDouble(1)
                }
            }
        } catch (e: JSONException) {
            log("Can't read what worked with the adapter, starting over: ${e.message}")
        }
    }

    /** For another adapter. */
    @Synchronized
    fun startOver() {
        for (talk in TALKS) scores[talk] = Score()
        for (cure in Cure.entries) cures[cure] = Tries()
        recent = Score()
        expected = null
        lean = Lean.open
        talk = TALKS.first()
        save("")
    }

    /** A known question took [took], with its setup. Returns true if [talk] is another one now. */
    @Synchronized
    fun asked(took: Long, isInTime: Boolean): Boolean {
        val before = talk
        recent.asked(took, isInTime)
        if (expected == null) scores.getValue(talk).asked(took, isInTime)
        judge()
        return talk != before
    }

    @Synchronized
    fun late() {
        recent.late()
        if (expected == null) scores.getValue(talk).late()
    }

    private fun judge() {
        val wanted = expected
        if (wanted != null) {
            if (lean == Lean.trying || lean == Lean.works) {
                // A car that's switched off costs a few questions too, but never this many.
                if (recent.asked - recent.inTime > MAX_LEAN_MISSES) {
                    lean = Lean.fails
                    log("Without the header every time, the adapter misses more ($recent), so it's back to that")
                    return choose(TALKS.first(), scores.getValue(TALKS.first()).takeIf { it.asked > 0 } ?: recent)
                }
                if (recent.asked >= CHECK_AFTER && lean == Lean.trying) {
                    lean = Lean.works
                    return choose(LEAN, recent)
                }
            }
            if (recent.asked < CHECK_AFTER) return
            if (talk == TALKS.first() && lean == Lean.open && recent.hits >= SOLID) {
                log("The adapter loses next to nothing ($recent), so the header goes out only for another ECU from here on")
                scores[talk] = recent
                lean = Lean.trying
                talk = LEAN
                recent = Score()
                return
            }
            if (recent.hits < POOR && recent.rate() < wanted / 2) {
                log("The adapter answers much less than before ($recent), trying other ways to talk to it")
                for (talk in TALKS) scores[talk] = Score()
                expected = null
                talk = TALKS.first()
            }
            recent = Score()
            return
        }
        val score = scores.getValue(talk)
        val best = scores.filterKeys { it != talk }.maxOf { (talk, score) -> worth(talk, score) }
        val isHopeless = score.asked >= MIN_ASKED && worth(talk, score) < best / 2 || score.rate() == 0.0 && score.ms >= DEAD_MS && best > 0
        if (score.ms < TRIAL_MS && !isHopeless) return
        log("Talking to the adapter with ${talk.name}: $score")
        if (score.hits >= GOOD && talk.spaces) return choose(talk, score)
        val next = TALKS.getOrNull(TALKS.indexOf(talk) + 1)
        if (next != null) talk = next
        else scores.maxBy { (talk, score) -> worth(talk, score) }.let { (talk, score) -> choose(talk, score) }
    }

    /** Without spaces only a few questions may go out, so it would have to be far better. */
    fun worth(talk: Talk, score: Score) = if (talk.spaces) score.rate() else score.rate() / 4

    private fun choose(talk: Talk, score: Score) {
        this.talk = talk
        expected = score.rate()
        recent = Score()
        log("The adapter works best with ${talk.name}: $score. ${cures()}")
        store()
    }

    /** What a [Lab] found out. It beats what was known. */
    @Synchronized
    fun learned(found: Map<Talk, Score>, cured: Map<Cure, Score>) {
        for ((cure, score) in cured) cures[cure] = Tries(score.inTime.toDouble(), score.asked.toDouble())
        val (talk, score) = found.maxByOrNull { (talk, score) -> worth(talk, score) } ?: return // Nothing got through, so nothing is known.
        if (score.inTime > 0) choose(talk, score)
    }

    /** What to try next on a deaf adapter: what worked most often, and what was hardly tried yet. */
    @Synchronized
    fun cure(): Cure = cures.entries.maxBy { (_, tries) -> tries.share + 0.6 / (1 + tries.tried) }.key

    /** Whether trying is still worth its time. */
    @Synchronized
    fun knowsCure() = cures.values.any { it.tried < 6 || it.share > 0.25 }

    @Synchronized
    fun cured(cure: Cure, worked: Boolean) = cures.getValue(cure).run {
        // Older tries fade, so a change shows.
        this.worked = this.worked * FADES + if (worked) 1 else 0
        tried = tried * FADES + 1
    }

    @Synchronized
    fun cures() = "When it's deaf: " + cures.entries.joinToString { (cure, tries) ->
        "${cure.name.lowercase()} helped %.0f of %.0f times".format(java.util.Locale.ROOT, tries.worked, tries.tried)
    }

    private fun store() {
        val json = JSONObject().put("talk", talk.name).put("rate", expected)
        json.put("lean", lean.name)
        for ((cure, tries) in cures) json.put(cure.name, org.json.JSONArray(listOf(tries.worked, tries.tried)))
        save(json.toString())
    }

    companion object {
        /** Version 0.2 lost one answer in 16. The one that sets the header only for another ECU was 0.8 to 0.11. */
        val TALKS = listOf(
            Talk("the header every time"),
            Talk("everything as in version 0.2", spaces = false, isBare = true),
            Talk("the header every time and 20 ms of rest", pauseMs = 20),
            Talk("the header every time and a fixed wait of 200 ms", waits = "32"),
            Talk("the header every time, 20 ms of rest, and a fixed wait of 200 ms", pauseMs = 20, waits = "32"),
            Talk("the header only for another ECU", setsHeader = false),
            Talk("the header every time and no spaces", spaces = false),
        )

        val LEAN = TALKS.first { !it.setsHeader && it.spaces && !it.isBare }

        /** Of all known questions, in time. */
        private const val SOLID = 0.99
        private const val MAX_LEAN_MISSES = 10

        /** Of asking known questions, which is about half of the time. */
        private const val TRIAL_MS = 30_000L
        private const val MIN_ASKED = 40

        /** Without a single answer. Two failed searches for the protocol take this long, and the screens stand still meanwhile. */
        private const val DEAD_MS = 12_000L
        private const val GOOD = 0.9
        private const val POOR = 0.6
        private const val CHECK_AFTER = 200
        private const val FADES = 0.95
    }
}
