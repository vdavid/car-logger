package com.veszelovszki.car.core

import com.veszelovszki.car.Json
import com.veszelovszki.car.elm.HeardLine
import java.io.File
import java.io.IOException

/**
 * What the car broadcasts, as `{"ts":<wall ms>,"id":"620","data":"<hex>"}` lines, and only when an ID's bytes differ from
 * the last ones stored for it. Lives in its own file, far from the samples.
 */
class CaptureLog(file: File, private val note: (String) -> Unit) {
    private val lines = JsonLog(file, MAX_BYTES)
    private val positionFile = File(file.path + ".next")
    private val last = HashMap<String, String>()
    private val countThisMinute = HashMap<String, Int>()
    private var minute = 0L
    private var failing = false

    init {
        for (line in lines.tail(REMEMBERED_LINES)) parse(line)?.let { (id, data) -> last[id] = data }
    }

    /** Where the sweep over all IDs goes on after a restart, since one stop is too short for all of it. */
    var position: Int
        get() = try { positionFile.readText().trim().toIntOrNull() ?: 0 } catch (_: IOException) { 0 }
        set(value) = writing { positionFile.writeText("$value") }

    /** [startedAt] is the wall clock at the start of listening. */
    @Synchronized
    fun heard(startedAt: Long, heard: List<HeardLine>) {
        if (startedAt / 60_000 != minute) {
            minute = startedAt / 60_000
            countThisMinute.clear()
        }
        val countThisTime = HashMap<String, Int>()
        val new = heard.mapNotNull { line ->
            val (id, data) = Decoder.frame(line) ?: return@mapNotNull null
            val sofar = countThisMinute[id] ?: 0
            // Some IDs carry counters. The smaller limit leaves room for what they say later in the minute.
            if (last[id] == data || sofar >= MAX_PER_MINUTE || (countThisTime[id] ?: 0) >= MAX_PER_LISTEN) return@mapNotNull null
            last[id] = data
            countThisMinute[id] = sofar + 1
            countThisTime.merge(id, 1, Int::plus)
            Json.obj("ts" to startedAt + line.offsetMs, "id" to id, "data" to data)
        }
        writing { lines.append(new) }
    }

    fun tail(count: Int): List<String> = lines.tail(count)

    /** One JSON line per ID: how many frames are stored, how many different ones, and which bytes ever changed, from 0. */
    fun summary(): List<String> {
        class Seen(val first: String) {
            var stored = 0
            var latest = first
            val payloads = HashSet<String>()
            val changed = sortedSetOf<Int>()
        }
        val ids = sortedMapOf<String, Seen>()
        lines.forEach { line ->
            val (id, data) = parse(line) ?: return@forEach
            val seen = ids.getOrPut(id) { Seen(data) }
            seen.stored++
            seen.latest = data
            if (!seen.payloads.add(data)) return@forEach
            val before = seen.first.chunked(2)
            val after = data.chunked(2)
            for (i in 0 until maxOf(before.size, after.size)) if (before.getOrNull(i) != after.getOrNull(i)) seen.changed += i
        }
        return ids.map { (id, seen) ->
            Json.obj(
                "id" to id, "stored" to seen.stored, "distinct" to seen.payloads.size,
                "changedBytes" to seen.changed, "latest" to seen.latest,
            )
        }
    }

    /** A full disk costs the captures, and says so once. */
    private fun writing(write: () -> Unit) {
        try {
            write()
            failing = false
        } catch (e: IOException) {
            if (!failing) note("Couldn't write the captures: ${e.message}")
            failing = true
        }
    }

    private fun parse(line: String) = written.matchEntire(line)?.destructured

    private companion object {
        const val MAX_BYTES = 8L * 1024 * 1024
        const val REMEMBERED_LINES = 20_000
        const val MAX_PER_MINUTE = 12
        const val MAX_PER_LISTEN = 3

        /** A line cut by a crash doesn't match, and gets skipped. */
        val written = Regex("""\{"ts":\d+,"id":"([0-9A-F]{3})","data":"([0-9A-F]+)"\}""")
    }
}
