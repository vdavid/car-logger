package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** What one drive's record is made from: the samples of [DriveHistory.KEYS], each key's in the order of time. */
class DriveSamples(val id: String, val from: Long, val to: Long, val byKey: Map<String, List<Point>>) {
    class Point(val ts: Long, val num: Double?, val text: String?)
}

/**
 * Sums up a drive's battery, 12 V, and fault code readings by the same rules as the server's `history.go`, for what the server doesn't have yet. The
 * record is in docs/architecture.md, "History". `catalog/history-golden.json` holds the two together, so change both at once.
 */
object DriveHistory {
    val KEYS = listOf(
        "raw_7e2_2181", "raw_7e2_2195", "raw_7e2_2141", "hv_current_a", "hv_soc_pct", "hv_battery_c", "battery_12v", "outside_c",
        "fault_codes", "since_codes_cleared_km",
    )
    private const val BLOCKS = 8

    /** Outside of these a block of seven lithium cells can't be, so the answer is something else. */
    private val blockMv = 17_500L..31_500L
    private const val CURRENT_HOLDS_MS = 60_000L
    private const val CURRENT_NEXT_MS = 3_000L
    private const val CHARGING_MV = 13_200L
    private const val MINUTE_MS = 60_000L
    private val states = listOf("rest", "work", "charge")

    /** Half goes up, as on the server. */
    private fun whole(value: Double) = floor(value + 0.5).toLong()
    private fun tenths(value: Double) = whole(value * 10)

    private fun bytes(hex: String?): IntArray? = try {
        if (hex == null || hex.length % 2 != 0) null else IntArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16) }
    } catch (_: NumberFormatException) {
        null
    }

    private fun blockVolts(hex: String?): List<Long>? {
        val data = bytes(hex)?.takeIf { it.size >= 2 * BLOCKS } ?: return null
        // Millivolts, from raw * 79.99 / 65535 volts.
        return List(BLOCKS) { ((data[2 * it] * 256L + data[2 * it + 1]) * 79_990 + 32_767) / 65_535 }.takeIf { all -> all.all { it in blockMv } }
    }

    private fun stateOf(deciAmps: Long) = when {
        deciAmps >= 150 -> "work"
        deciAmps <= -150 -> "charge"
        deciAmps in -50..50 -> "rest"
        else -> null
    }

    /** The current around [ts], and what the battery was doing, null if that isn't clear. */
    private fun currentAt(current: List<DriveSamples.Point>, ts: Long): Pair<Long?, String?> {
        val i = lastAt(current, ts)
        if (i < 0 || ts - current[i].ts > CURRENT_HOLDS_MS) return null to null
        val amps = tenths(current[i].num!!)
        val next = current.getOrNull(i + 1)?.takeIf { it.ts - ts <= CURRENT_NEXT_MS }
        val state = stateOf(amps)
        return amps to state.takeIf { next == null || stateOf(tenths(next.num!!)) == state }
    }

    /** The index of the last point at [ts] or earlier, or -1. */
    private fun lastAt(points: List<DriveSamples.Point>, ts: Long): Int {
        var low = 0
        var high = points.size
        while (low < high) {
            val middle = (low + high) / 2
            if (points[middle].ts <= ts) low = middle + 1 else high = middle
        }
        return low - 1
    }

    private class State {
        var n = 0L
        val v = LongArray(BLOCKS)
        val off = LongArray(BLOCKS)
        val low = LongArray(BLOCKS)

        fun add(volts: List<Long>) {
            val sorted = volts.sorted()
            val median = (sorted[BLOCKS / 2 - 1] + sorted[BLOCKS / 2]) / 2
            n++
            for ((i, mv) in volts.withIndex()) {
                v[i] += mv
                off[i] += mv - median
                if (mv == sorted[0]) low[i]++
            }
        }

        fun json() = JSONObject().put("n", n).put("v", array(v)).put("off", array(off)).put("low", array(low))
    }

    private fun array(values: LongArray) = JSONArray().also { array -> values.forEach { array.put(it) } }
    private fun row(vararg values: Long?) = JSONArray().also { array -> values.forEach { array.put(it ?: JSONObject.NULL) } }

    fun reduce(drive: DriveSamples): JSONObject {
        fun nums(key: String) = drive.byKey[key].orEmpty().filter { it.num != null }
        fun texts(key: String) = drive.byKey[key].orEmpty().filter { it.text != null }
        val json = JSONObject().put("id", drive.id).put("from", drive.from).put("to", drive.to)
        blocks(texts("raw_7e2_2181"), nums("hv_current_a"), nums("hv_soc_pct"))?.let { json.put("blocks", it) }
        texts("raw_7e2_2195").lastOrNull { usableOhms(it.text) != null }?.let { json.put("ohm", row(it.ts, *usableOhms(it.text)!!)) }
        volts(nums("battery_12v"))?.let { json.put("v12", it) }
        fun sum(name: String, values: List<Long>) { if (values.isNotEmpty()) json.put(name, row(values.sum(), values.size.toLong())) }
        sum("hybridC", nums("hv_battery_c").map { tenths(it.num!!) })
        sum("outsideC", nums("outside_c").map { tenths(it.num!!) })
        sum("batteryC", texts("raw_7e2_2141").mapNotNull { p -> bytes(p.text)?.getOrNull(4)?.takeIf { it in 1..0xFE }?.let { (it - 40) * 10L } })
        val codes = JSONArray()
        for (point in texts("fault_codes")) addRun(codes, point.ts, point.ts, point.text!!)
        if (codes.length() > 0) json.put("codes", codes)
        nums("since_codes_cleared_km").map { row(it.ts, it.num!!.toLong()) }
            .map { JSONObject().put("first", it).put("last", it) }.reduceOrNull(::addCleared)?.let { json.put("cleared", it) }
        return json
    }

    private fun usableOhms(hex: String?): Array<Long?>? =
        bytes(hex)?.takeIf { it.size >= BLOCKS }?.take(BLOCKS)?.takeIf { all -> all.none { it == 0 || it == 0xFF } }?.map { it.toLong() }?.toTypedArray()

    private fun blocks(answers: List<DriveSamples.Point>, current: List<DriveSamples.Point>, charge: List<DriveSamples.Point>): JSONObject? {
        val all = State()
        val byState = HashMap<String, State>()
        var spreadSum = 0L
        var spreadMax = 0L
        var last: JSONArray? = null
        var minute = -1L
        val perMinute = JSONArray()
        for (point in answers) {
            val volts = blockVolts(point.text) ?: continue
            val (amps, state) = currentAt(current, point.ts)
            all.add(volts)
            if (state != null) byState.getOrPut(state, ::State).add(volts)
            val spread = volts.max() - volts.min()
            spreadSum += spread
            spreadMax = max(spreadMax, spread)
            val percent = charge.getOrNull(lastAt(charge, point.ts))?.let { whole(it.num!!) }
            last = row(point.ts, amps, percent, *volts.toTypedArray())
            if (point.ts / MINUTE_MS != minute) {
                minute = point.ts / MINUTE_MS
                perMinute.put(last)
            }
        }
        if (last == null) return null
        val json = JSONObject().put("all", all.json()).put("spread", row(spreadSum, spreadMax)).put("last", last).put("answers", perMinute)
        for ((name, state) in byState) json.put(name, state.json())
        return json
    }

    private fun volts(points: List<DriveSamples.Point>): JSONObject? {
        if (points.isEmpty()) return null
        val values = points.map { it.ts to whole(it.num!! * 1_000) }
        val firsts = values.distinctBy { it.first / MINUTE_MS }
        val json = JSONObject().put("n", values.size).put("sum", values.sumOf { it.second })
            .put("min", values.minOf { it.second }).put("max", values.maxOf { it.second })
            .put("points", JSONArray().also { array -> firsts.forEach { array.put(row(it.first, it.second)) } })
        val off = firsts.filter { it.second < CHARGING_MV }
        if (off.isNotEmpty()) json.put("off", JSONArray().also { array -> off.forEach { array.put(row(it.first, it.second)) } })
        return json
    }

    private fun addRun(runs: JSONArray, from: Long, to: Long, codes: String) {
        val last = runs.optJSONObject(runs.length() - 1)
        if (last?.getString("codes") == codes) last.put("to", max(last.getLong("to"), to))
        else runs.put(JSONObject().put("from", from).put("to", to).put("codes", codes))
    }

    private fun addCleared(a: JSONObject, b: JSONObject): JSONObject {
        val before = a.getJSONArray("last")
        val after = b.getJSONArray("first")
        val drops = JSONArray()
        a.optJSONArray("drops").each { drops.put(it) }
        if (after.getLong(1) < before.getLong(1)) drops.put(row(before.getLong(0), after.getLong(0), after.getLong(1)))
        b.optJSONArray("drops").each { drops.put(it) }
        return JSONObject().put("first", a.getJSONArray("first")).put("last", b.getJSONArray("last"))
            .also { if (drops.length() > 0) it.put("drops", drops) }
    }

    private fun JSONArray?.each(action: (Any) -> Unit) {
        if (this != null) for (i in 0 until length()) action(get(i))
    }

    private fun add(a: JSONArray, b: JSONArray) = JSONArray().also { sum -> for (i in 0 until a.length()) sum.put(a.getLong(i) + b.getLong(i)) }

    /** Rows of a minute that both have stay once. */
    private fun rows(a: JSONArray?, b: JSONArray?): JSONArray? {
        if (a == null || b == null) return a ?: b
        val all = JSONArray()
        var minute = -1L
        for (part in listOf(a, b)) part.each {
            val at = (it as JSONArray).getLong(0) / MINUTE_MS
            if (at != minute) all.put(it)
            minute = at
        }
        return all
    }

    /**
     * Two parts of one drive, [a] the earlier one. Everything adds up as if it had been one, except for what looks at two samples at once: the current next to
     * a block answer, across the seam.
     */
    @Throws(JSONException::class)
    fun merge(a: JSONObject, b: JSONObject): JSONObject {
        val json = JSONObject().put("id", a.getString("id"))
            .put("from", min(a.getLong("from"), b.getLong("from"))).put("to", max(a.getLong("to"), b.getLong("to")))
        fun both(name: String, combine: (JSONObject, JSONObject) -> JSONObject) {
            val one = a.optJSONObject(name)
            val other = b.optJSONObject(name)
            (if (one != null && other != null) combine(one, other) else one ?: other)?.let { json.put(name, it) }
        }
        both("blocks", ::mergeBlocks)
        both("v12") { one, other ->
            JSONObject().put("n", one.getLong("n") + other.getLong("n")).put("sum", one.getLong("sum") + other.getLong("sum"))
                .put("min", min(one.getLong("min"), other.getLong("min"))).put("max", max(one.getLong("max"), other.getLong("max")))
                .also { for (name in listOf("points", "off")) rows(one.optJSONArray(name), other.optJSONArray(name))?.let { rows -> it.put(name, rows) } }
        }
        both("cleared", ::addCleared)
        (b.optJSONArray("ohm") ?: a.optJSONArray("ohm"))?.let { json.put("ohm", it) }
        for (name in listOf("hybridC", "batteryC", "outsideC")) {
            val one = a.optJSONArray(name)
            val other = b.optJSONArray(name)
            (if (one != null && other != null) add(one, other) else one ?: other)?.let { json.put(name, it) }
        }
        val runs = JSONArray()
        for (part in listOf(a, b)) part.optJSONArray("codes").each {
            it as JSONObject
            addRun(runs, it.getLong("from"), it.getLong("to"), it.getString("codes"))
        }
        if (runs.length() > 0) json.put("codes", runs)
        return json
    }

    private fun mergeBlocks(a: JSONObject, b: JSONObject): JSONObject {
        val json = JSONObject()
        for (name in states + "all") {
            val one = a.optJSONObject(name)
            val other = b.optJSONObject(name)
            val sum = if (one == null || other == null) one ?: other else JSONObject().put("n", one.getLong("n") + other.getLong("n"))
                .also { for (field in listOf("v", "off", "low")) it.put(field, add(one.getJSONArray(field), other.getJSONArray(field))) }
            if (sum != null) json.put(name, sum)
        }
        val spreads = listOf(a.getJSONArray("spread"), b.getJSONArray("spread"))
        json.put("spread", row(spreads.sumOf { it.getLong(0) }, spreads.maxOf { it.getLong(1) }))
        json.put("last", b.getJSONArray("last"))
        rows(a.optJSONArray("answers"), b.optJSONArray("answers"))?.let { json.put("answers", it) }
        return json
    }
}
