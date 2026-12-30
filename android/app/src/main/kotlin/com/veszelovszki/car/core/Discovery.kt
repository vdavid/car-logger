package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Which requests may show what an item of the checklist does. It comes from `catalog/private/discovery.json` (catalog/CLAUDE.md), since the names that lead there are
 * private. Without that file, every item gets the wide search over what's public.
 */
class DiscoveryPlan private constructor(private val items: Map<String, List<Request>>, private val search: Map<String, List<Request>>, private val usual: List<Request>) {
    /** Those that need no wide search. */
    val known get() = items.keys

    fun requests(item: String, isWide: Boolean): List<Request> = if (isWide) search[item] ?: usual else items[item].orEmpty()

    companion object {
        private const val USUAL = "default"

        fun parse(json: String?, catalog: Catalog): DiscoveryPlan {
            // What could identify the car or its keys stays out, since the answers go to the page and the debug server.
            val all = catalog.requests.filter { it.ask is Ask.Query && !it.isPersonal && !it.isSpeed }
            fun pick(names: JSONArray): List<Request> = List(names.length(), names::getString)
                .flatMap { name -> all.filter { "$it" == name || "$it".substringBeforeLast(' ') == name } }.distinct()
            fun lists(of: JSONObject?) = of?.keys()?.asSequence()?.associateWith { pick(of.getJSONArray(it)) }.orEmpty().filterValues { it.isNotEmpty() }
            val root = json?.let(::JSONObject)
            require(root == null || root.getInt("version") == 1) { "unknown version of the discovery list" }
            val search = lists(root?.optJSONObject("search"))
            return DiscoveryPlan(lists(root?.optJSONObject("items")), search - USUAL, search[USUAL] ?: all.filter { !it.toString().startsWith("7E") })
        }
    }
}

/**
 * Discovery mode, temporary: finds out in the standing car which value belongs to which switch. While it [isOn], [Poller] asks only what [next] says, and the speed now and then.
 *
 * An item is a few steps, like opening a door and closing it. Before each, every request has to answer once. Then David taps and does it within two seconds. The step is over after
 * at least [Item.minMs], and once every request was answered twice since the tap, the last time to a question from after those two seconds. An earlier one may be older than what he did.
 *
 * Called from the poller's thread and the page's. Everything goes to [save] and [upload] as it happens: marks, raw answers, and a summary per step.
 */
class Discovery(
    private val plan: DiscoveryPlan,
    private val clock: Clock,
    /** Not refused, and not resting after it disturbed the adapter. */
    private val mayAsk: (Request) -> Boolean = { true },
    /** Whether the car ever answered it. The wide search asks only those. */
    private val answers: (Request) -> Boolean = { true },
    /** One line of JSON, for the phone's own file. */
    private val save: (String) -> Unit = {},
    /** The same for the server, as a sample: when, key, and text. */
    private val upload: (Long, String, String) -> Unit = { _, _, _ -> },
    private val onStepDone: () -> Unit = {},
    private val onChange: () -> Unit = {},
) {
    private enum class Phase { WAITING, READY, TIMING, SILENT, FINISHED }

    /** One place in an answer: [from] and [to] are the whole byte, and [mask] has the bits that changed. */
    private class Change(val request: Request, val byte: Int, val mask: Int, val from: Int?, val to: Int?, val isBack: Boolean) {
        fun fields() = mapOf("request" to "$request", "byte" to byte, "mask" to hex(mask), "from" to hex(from), "to" to hex(to), "back" to isBack)
        private fun hex(value: Int?) = value?.let { "%02X".format(it) } ?: "--"
    }

    private class Result(val step: Int, val changes: List<Change>, val unanswered: Int)

    private class Asked(val request: Request) {
        var askedAt = Long.MIN_VALUE
        var misses = 0
        var isSilent = false

        /** The last answer that was there before the tap. */
        var before: ByteArray? = null

        /** Bits that changed once and twice since the last step without anybody tapping. The latter change by themselves. */
        var once = ByteArray(0)
        var twice = ByteArray(0)
        val since = mutableListOf<ByteArray>()
        var lastSinceAt = 0L

        fun rests(bytes: ByteArray) {
            before?.let { old ->
                once = once.copyOf(bytes.size)
                twice = twice.copyOf(bytes.size)
                for (i in bytes.indices) {
                    val changed = bytes[i].toInt() xor (old.getOrNull(i) ?: bytes[i]).toInt()
                    twice[i] = (twice[i].toInt() or (once[i].toInt() and changed)).toByte()
                    once[i] = (once[i].toInt() or changed).toByte()
                }
            }
            before = bytes
        }

        /** The bits of a number that moves by itself: the highest that did, and all below it. */
        fun restless(byte: Int): Int {
            val bits = (twice.getOrNull(byte)?.toInt() ?: 0) and 0xFF
            return if (bits == 0) 0 else (Integer.highestOneBit(bits) shl 1) - 1
        }

        fun startOver() {
            before = null
            stepOver()
        }

        fun stepOver() {
            since.lastOrNull()?.let { before = it }
            since.clear()
            once = ByteArray(0)
            twice = ByteArray(0)
        }
    }

    private class Item(val id: String, val title: String, val steps: Int, val minMs: Long, val isWide: Boolean, val asked: List<Asked>) {
        var step = 0
        var phase = Phase.WAITING
        val results = mutableListOf<Result>()

        /** By the wall clock, like the answers. */
        var tappedAt = 0L

        /** Answers to questions from before this may be older than what David did. */
        val actedBy get() = tappedAt + minMs - 1_000
        val heeded get() = asked.filter { !it.isSilent }
        val rounds get() = if (isWide) 1 else 2
        fun isSettled(it: Asked) = it.since.size >= rounds && it.lastSinceAt >= actedBy
    }

    private var on = false
    private var ended: String? = null
    private var isPaused = false
    private var needsParking = false
    private var lastTapAt = 0L
    private var item: Item? = null

    /** How many questions are out, and since when. */
    private var outSize = 0
    private var outAt = 0L

    /** What one question takes, setup included. */
    private var questionMs = 450.0
    private val ticks = LinkedHashMap<String, String>()

    /** The page looks at it. */
    @Volatile var isShown = false

    @get:Synchronized val isOn: Boolean get() {
        if (on && clock.mono() - lastTapAt >= IDLE_MS) end("idle")
        return on
    }

    /** The ticks from earlier, from what [save] got then. */
    @Synchronized
    fun recall(line: String) {
        if (!line.startsWith(MARK)) return
        try {
            tick(JSONObject(line))
        } catch (_: JSONException) { // Cut off by a crash.
        }
    }

    private fun tick(mark: JSONObject) {
        val id = mark.optString("item")
        when (mark.getString("phase")) {
            "finished" -> ticks[id] = if (mark.getBoolean("changed")) "changed" else "nothing"
            "skipped" -> ticks[id] = "skipped"
            "reset" -> ticks.clear()
        }
    }

    // What the page asks for.

    @Synchronized
    fun start() {
        if (!on) {
            on = true
            isPaused = false
            ended = null
            item = null
            mark("start")
        }
        tapped()
    }

    @Synchronized
    fun leave() = end("left")

    /** The connection is gone, so normal polling is what comes back with the next one. */
    @Synchronized
    fun lost() = end("lost")

    private fun end(why: String) {
        if (!on) return
        mark("end", "why" to why)
        on = false
        ended = why
        item = null
        onChange()
    }

    /** Also to repeat one. [steps] and [minMs] come from the page's checklist. */
    @Synchronized
    fun choose(id: String, title: String, steps: Int, minMs: Long, isWide: Boolean) {
        if (!on) return
        val wide = isWide || id !in plan.known
        val asked = plan.requests(id, wide).filter { mayAsk(it) && (!wide || answers(it)) }.map(::Asked)
        val next = Item(id, title.take(MAX_TEXT), steps.coerceIn(1, 12), minMs.coerceIn(3_000, 15_000), wide, asked)
        if (asked.isEmpty()) next.phase = Phase.SILENT
        item = next
        mark("chosen", "title" to next.title, "steps" to next.steps, "wide" to wide, "requests" to JSONArray(asked.map { "${it.request}" }))
        tapped()
    }

    /** “Now”: David does it within two seconds. */
    @Synchronized
    fun now() {
        val item = item?.takeIf { on && !isPaused && it.phase == Phase.READY } ?: return
        item.phase = Phase.TIMING
        item.tappedAt = clock.wall()
        mark("tap")
        tapped()
    }

    @Synchronized
    fun skip() {
        if (item == null) return
        mark("skipped")
        item = null
        tapped()
    }

    /** Back to the list. */
    @Synchronized
    fun drop() {
        if (item == null) return
        if (item?.phase != Phase.FINISHED) mark("dropped")
        item = null
        tapped()
    }

    @Synchronized
    fun other(text: String) {
        if (item == null || text.isBlank()) return
        mark("other", "text" to text.trim().take(MAX_TEXT))
        tapped()
    }

    @Synchronized
    fun reset() {
        mark("reset")
        tapped()
    }

    private fun tapped() {
        lastTapAt = clock.mono()
        onChange()
    }

    // What the poller asks for and tells.

    /** The mode works only while the car stands, for sure. */
    @Synchronized
    fun stands(isStanding: Boolean) {
        if (!on || isPaused == !isStanding) return
        isPaused = !isStanding
        mark(if (isPaused) "paused" else "resumed")
        // Whatever was going on isn't comparable any more, so the step begins again.
        item?.takeIf { it.phase in OPEN }?.let {
            it.phase = Phase.WAITING
            it.asked.forEach(Asked::startOver)
        }
        onChange()
    }

    /** What to ask now, several only behind one sub-address. Empty for nothing. */
    @Synchronized
    fun next(isParked: Boolean): List<Request> {
        close()
        val item = item?.takeIf { isOn && !isPaused && it.phase in OPEN } ?: return emptyList()
        advance(item)
        if (item.phase !in OPEN) return emptyList()
        val may = item.heeded.filter { isParked || !it.request.onlyStandingStill }.sortedBy { it.askedAt }
        val waits = may.size < item.heeded.size
        if (waits != needsParking) {
            needsParking = waits
            onChange()
        }
        val first = may.firstOrNull() ?: return emptyList()
        val address = (first.request.ask as Ask.Query).subAddress
        val batch = if (address == null) listOf(first) else may.filter { (it.request.ask as Ask.Query).subAddress == address }.take(BATCH)
        outAt = clock.mono()
        for (asked in batch) asked.askedAt = outAt
        // The setup behind 750 takes longer than a question, so one that's alone there goes twice.
        val requests = batch.map { it.request }.let { if (address != null && it.size == 1) it + it else it }
        outSize = batch.size
        return requests
    }

    /** The questions of the last turn are through. One that the adapter never sent, since it lost its setup, is no miss: it goes out again. */
    private fun close() {
        if (outSize > 0) questionMs += ((clock.mono() - outAt).toDouble() / outSize - questionMs) / 4
        outSize = 0
        val item = item ?: return
        val missed = item.heeded.filter { it.misses >= if (item.isWide) 2 else 3 }.ifEmpty { return }
        for (asked in missed) {
            asked.isSilent = true
            save(line("kind" to "silent", "ts" to clock.wall(), "item" to item.id, "request" to "${asked.request}"))
        }
        if (item.heeded.isEmpty()) {
            item.phase = Phase.SILENT
            mark("silent")
        }
        onChange()
    }

    /** The adapter said something to it, maybe only that nobody answered. [heard] follows if it was an answer. */
    @Synchronized
    fun replied(request: Request) {
        if (on && !isPaused) item?.asked?.find { it.request == request }?.let { it.misses++ }
    }

    /** By the wall clock: when the question went out, at the latest, and when the answer came. */
    @Synchronized
    fun heard(request: Request, bytes: ByteArray, askedAt: Long, heardAt: Long) {
        val item = item?.takeIf { on && !isPaused } ?: return
        val asked = item.asked.find { it.request == request } ?: return
        asked.misses = 0
        val hex = bytes.joinToString("") { "%02X".format(it) }
        save(line("kind" to "answer", "ts" to heardAt, "asked" to askedAt, "request" to "$request", "hex" to hex))
        "$askedAt $request $hex".let { if (it.length <= MAX_SAMPLE) upload(heardAt, ANSWER_KEY, it) }
        if (item.phase == Phase.TIMING) {
            if (heardAt < item.tappedAt) asked.before = bytes
            // Asked before the tap and answered after it, it may show either.
            if (askedAt < item.tappedAt) return
            asked.since += bytes
            asked.lastSinceAt = askedAt
        } else asked.rests(bytes)
        advance(item)
        onChange()
    }

    private fun advance(item: Item) {
        val asked = item.heeded
        if (item.phase == Phase.WAITING && asked.isNotEmpty() && asked.all { it.before != null }) {
            item.phase = Phase.READY
            mark("ready")
        }
        if (item.phase != Phase.TIMING || clock.wall() - item.tappedAt < item.minMs || !asked.all(item::isSettled)) return
        finish(item)
    }

    private fun finish(item: Item) {
        val changes = item.heeded.flatMap(::changes)
        val result = Result(item.step, changes, item.asked.size - item.heeded.size)
        item.results += result
        fun hex(bytes: ByteArray?) = bytes?.joinToString("") { "%02X".format(it) } ?: JSONObject.NULL
        val answers = item.heeded.associate {
            "${it.request}" to JSONObject(mapOf("before" to hex(it.before), "during" to JSONArray(it.since.map(::hex)), "after" to hex(it.since.lastOrNull())))
        }
        fun summary(shown: Int) = arrayOf(
            "kind" to "result", "ts" to clock.wall(), "item" to item.id, "step" to item.step, "tapped" to item.tappedAt, "unanswered" to result.unanswered,
            "changed" to changes.size, "changes" to JSONArray(changes.take(shown).map { JSONObject(it.fields()) }),
        )
        save(line(*summary(changes.size), "answers" to JSONObject(answers)))
        // As many of the changes as a sample holds. The raw answers are samples of their own.
        generateSequence(MAX_SHOWN) { it - 1 }.map { line(*summary(it)) }.first { it.length <= MAX_SAMPLE }.let { upload(clock.wall(), RESULT_KEY, it) }
        mark("done")
        for (asked in item.asked) asked.stepOver()
        if (++item.step < item.steps) item.phase = Phase.READY
        else {
            item.phase = Phase.FINISHED
            mark("finished", "changed" to item.results.any { it.changes.isNotEmpty() })
        }
        onStepDone()
    }

    private fun changes(asked: Asked): List<Change> {
        val before = asked.before ?: return emptyList()
        val last = asked.since.last()
        return (0 until maxOf(before.size, asked.since.maxOf { it.size })).mapNotNull { i ->
            val old = before.getOrNull(i)?.toInt()?.and(0xFF)
            val news = asked.since.map { it.getOrNull(i)?.toInt()?.and(0xFF) }
            val mask = news.fold(0) { bits, new -> bits or if (new == null || old == null) (if (new == old) 0 else 0xFF) else new xor old } and asked.restless(i).inv()
            if (mask == 0) return@mapNotNull null
            val differs = { new: Int? -> new == null || old == null || new xor old and mask != 0 }
            val end = last.getOrNull(i)?.toInt()?.and(0xFF)
            Change(asked.request, i, mask, old, news.last { it != old && differs(it) }, isBack = end == old || !differs(end))
        }
    }

    private fun mark(phase: String, vararg more: Pair<String, Any?>) {
        val item = item
        val fields = listOfNotNull("kind" to "mark", "phase" to phase, "ts" to clock.wall(), item?.let { "item" to it.id }, item?.let { "step" to it.step })
        val whole = line(*fields.toTypedArray(), *more)
        save(whole)
        upload(clock.wall(), MARK_KEY, if (whole.length <= MAX_SAMPLE) whole else line(*fields.toTypedArray(), *more.filter { it.first != "requests" }.toTypedArray()))
        tick(JSONObject(whole))
    }

    /** In this order, unlike [JSONObject]'s own. */
    private fun line(vararg fields: Pair<String, Any?>) =
        fields.joinToString(",", "{", "}") { (key, value) -> "${JSONObject.quote(key)}:${if (value is String) JSONObject.quote(value) else "$value"}" }

    /** The bridge's `discovery`. For the page only. */
    @Synchronized
    fun state(): Map<String, Any> = buildMap {
        put("on", isOn)
        put("known", plan.known)
        put("ticks", ticks.toMap())
        ended?.let { put("ended", it) }
        if (on && isPaused) put("paused", true)
        val item = item ?: return@buildMap
        val asked = item.heeded
        val isTiming = item.phase == Phase.TIMING
        val answered = asked.count { if (isTiming) item.isSettled(it) else it.before != null }
        put("item", buildMap {
            put("id", item.id)
            put("title", item.title)
            put("step", item.step)
            put("phase", item.phase.name.lowercase())
            put("wide", item.isWide)
            put("answered", answered)
            put("of", asked.size)
            put("unanswered", item.asked.size - asked.size)
            // How long a whole round takes, as far as anyone knows.
            put("seconds", Math.ceil(asked.size * questionMs / 1_000).toInt())
            if (needsParking && item.phase in OPEN) put("needsParking", true)
            if (isTiming) {
                put("until", item.tappedAt + item.minMs)
                put("changing", asked.any { it.since.isNotEmpty() && changes(it).isNotEmpty() })
            }
            put("results", item.results.map { result ->
                mapOf(
                    "step" to result.step, "changed" to result.changes.size, "unanswered" to result.unanswered,
                    "changes" to result.changes.take(MAX_SHOWN).map { it.fields() },
                )
            })
        })
    }

    companion object {
        const val MARK_KEY = "discovery_mark"
        const val ANSWER_KEY = "discovery_answer"
        const val RESULT_KEY = "discovery_result"

        /** How often the speed gets asked, how old the last one may be, and how long the car has to stand. */
        const val SPEED_MS = 2_000L
        const val SURE_MS = 8_000L
        const val STANDS_MS = 3_000L
        private const val MARK = "{\"kind\":\"mark\""
        private const val IDLE_MS = 20 * 60_000L

        /** [com.veszelovszki.car.elm.ElmSession.MAX_BATCH] */
        private const val BATCH = 4
        private const val MAX_SHOWN = 6
        private const val MAX_TEXT = 120

        /** What the server takes. */
        private const val MAX_SAMPLE = 1_000
        private val OPEN = setOf(Phase.WAITING, Phase.READY, Phase.TIMING)

        /** The last session's lines, from its start on. */
        fun lastSession(lines: List<String>) = lines.drop(maxOf(0, lines.indexOfLast { it.startsWith("$MARK,\"phase\":\"start\"") }))
    }
}
