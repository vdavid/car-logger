package com.veszelovszki.car.core

import org.json.JSONException
import org.json.JSONObject

/**
 * For a signal whose code stands for two things, like `A/B`. [standing] can only be true while the car stands, and [otherwise] is the other one.
 * Which of them it is may be known by another signal, [by], which [says] something while it's [standing]. That's a guess until [Splits] has seen it hold.
 */
data class Split(val text: String, val standing: String, val otherwise: String, val by: String, val says: String)

/**
 * Tells apart what a [Split] leaves open, and stays with the open text whenever that isn't sure. The second signal has to earn its trust on this
 * car: it must never say "standing" while the first one says something else, over [PROOFS] looks at a speed that rules out most coincidences, and it must have
 * said it at least once when it could be true. Two contradictions end it for good. So a wrong guess in the catalog costs only the answer.
 *
 * Times are those of the readings, and a value counts only close to another one. On the poller's thread.
 */
class Splits(catalog: Catalog, saved: String? = null, private val log: (String) -> Unit = {}, private val save: (String) -> Unit = {}) {
    /** A reading, and how often its request wants to be asked. */
    data class Told(val reading: Reading, val tier: Tier?)

    private class Said(val text: String, val at: Long)

    /** [name] changes with whatever the proof rests on. */
    private class State(val key: String, val tier: Tier, val split: Split, val asker: Request, val name: String) {
        var agreed = 0
        var refuted = 0
        var wasSeen = false
        var last: Said? = null

        /** Since when [last] is the same. */
        var since = 0L
        var hint: Said? = null

        /** What [last] was when [hint] came, until the next one shows whether it still was. */
        var before: Said? = null
        var shown: String? = null

        /** [last] is open, and the second signal can settle it as soon as it's asked again. */
        var isWaiting = false

        val isUseless get() = refuted >= REFUTED
        val isTrusted get() = !isUseless && agreed >= PROOFS && wasSeen
        val isOpen get() = last?.text == split.text
    }

    private val states = catalog.requests.flatMap { request ->
        request.signals.mapNotNull { signal ->
            val split = signal.split ?: return@mapNotNull null
            val asker = catalog.requests.first { other -> other.signals.any { it.key == split.by } }
            val by = asker.signals.first { it.key == split.by }
            State(signal.key, request.tier, split, asker, "$request $asker ${by.bitOffset} ${by.bitLength} ${split.says} ${by.map}")
        }
    }
    private var kmh = 0.0
    private var kmhAt: Long? = null

    init {
        try {
            val json = JSONObject(saved ?: "{}")
            for (state in states) json.optJSONObject(state.key)?.takeIf { it.optString("name") == state.name }?.let {
                state.agreed = it.getInt("agreed")
                state.refuted = it.getInt("refuted")
                state.wasSeen = it.getBoolean("seen")
            }
        } catch (e: JSONException) {
            log("Can't read which signals proved themselves, starting over: ${e.message}")
        }
    }

    /** Null for any request that settles nothing. */
    fun tierOf(request: Request): Tier? = states.filter { it.asker == request }.minOfOrNull {
        when {
            it.isUseless -> request.tier
            else -> minOf(request.tier, Tier.medium)
        }
    }

    /** Whom to ask right now, so that a reading that was held back can be told. */
    val wanted: Request? get() = states.find { it.isWaiting }?.asker

    /** What was held back and didn't get settled, with its open text. */
    fun release(): List<Told> = states.filter { it.isWaiting }.map { state ->
        state.isWaiting = false
        state.shown = state.split.text
        Told(Reading(state.key, text = state.split.text), state.tier)
    }

    /**
     * The readings as they should be shown and stored, those of a split signal also when only the second one or the speed came. One that the second
     * signal can settle is held back: see [wanted] and [release].
     */
    fun took(ts: Long, readings: List<Reading>): List<Told> {
        readings.find { it.key == "speed_kmh" }?.num?.let {
            kmh = it
            kmhAt = ts
        }
        val told = readings.mapNotNull { reading ->
            val state = states.find { it.key == reading.key }
            if (state == null || reading.text == null) return@mapNotNull Told(reading, null)
            val text = heard(state, Said(reading.text, ts))
            // What it said before this look may be over by now.
            state.isWaiting = text == state.split.text && state.isTrusted && isStill(ts)
            if (state.isWaiting) null else Told(reading.copy(text = text), null)
        }
        val more = states.mapNotNull { state ->
            if (readings.any { it.key == state.key }) return@mapNotNull null
            val hint = readings.find { it.key == state.split.by }?.text
            if (hint != null) {
                state.hint = Said(hint, ts)
                state.before = state.last
            }
            val movedOff = state.shown == state.split.standing && kmhAt == ts && kmh > 0
            val isNews = hint != null && state.isOpen && ts - state.last!!.at in 0..CLOSE_MS
            if (movedOff || isNews) state.isWaiting = false
            if (movedOff || isNews) Told(Reading(state.key, text = settle(state, ts)), state.tier) else null
        }
        return told + more
    }

    private fun heard(state: State, now: Said): String {
        val last = state.last
        if (last?.text != now.text) state.since = now.at
        state.last = now
        val hint = state.hint
        // Only between two of the same, or it could have changed in the meantime.
        if (hint != null && state.before != null && state.before === last && last!!.text == now.text && now.at - last.at in 0..APART_MS) judge(state, hint, now)
        state.before = null
        return settle(state, now.at)
    }

    private fun judge(state: State, hint: Said, now: Said) {
        if (state.isUseless) return
        val saysStanding = hint.text == state.split.says
        val isFast = isSpeedKnown(now.at) && kmh >= FAST_KMH
        val wasTrusted = state.isTrusted
        when {
            saysStanding && (!state.isOpen || isFast) -> {
                state.refuted++
                state.agreed = 0
                if (state.isUseless) log("${state.split.by} doesn't tell ${state.split.text} apart: it said ${state.split.says} when that couldn't be")
            }
            saysStanding && isStill(now.at) && !state.wasSeen -> state.wasSeen = true
            !saysStanding && !state.isOpen && isFast && state.agreed < PROOFS -> state.agreed++
            else -> return
        }
        if (!wasTrusted && state.isTrusted) log("${state.split.by} tells ${state.split.text} apart")
        val json = JSONObject()
        for (each in states) json.put(each.key, JSONObject().put("name", each.name).put("agreed", each.agreed).put("refuted", each.refuted).put("seen", each.wasSeen))
        save(json.toString())
    }

    private fun isSpeedKnown(at: Long) = kmhAt.let { it != null && at - it in 0..CLOSE_MS }
    private fun isStill(at: Long) = isSpeedKnown(at) && kmh == 0.0

    private fun settle(state: State, at: Long): String {
        val last = state.last!!
        val hint = state.hint
        val text = when {
            !state.isOpen -> last.text
            // It moved between two looks that both said so.
            kmh > 0 && isSpeedKnown(at) && kmhAt!! in state.since..last.at -> state.split.otherwise
            state.isTrusted && isStill(at) && hint != null && hint.at >= last.at && at - hint.at in 0..CLOSE_MS ->
                if (hint.text == state.split.says) state.split.standing else state.split.otherwise
            else -> state.split.text
        }
        state.shown = text
        return text
    }

    private companion object {
        const val PROOFS = 20
        const val REFUTED = 2

        /** Slower, a coincidence can last for minutes. */
        const val FAST_KMH = 20.0
        const val CLOSE_MS = 5_000L

        /** Between two answers to the same question. */
        const val APART_MS = 10_000L
    }
}
