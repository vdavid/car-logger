package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The history behind Service's battery and fault code pages: the server's record of every drive (docs/architecture.md, "History"), kept for offline, plus
 * what this phone hasn't uploaded yet. An older server doesn't have it, and then it's only what's still on the phone.
 */
class HistoryCopy(file: File, baseUrl: String, token: String, store: Store, clock: Clock, log: (String) -> Unit) :
    ServerCopy("History", file, baseUrl, token, store, clock, log) {
    override val path get() = "/v1/history?device=${store.device}"
    override val what get() = "the history"

    /** The bridge's `BatteryHistory`. */
    override fun page(): String {
        val copy = copy
        val drives = LinkedHashMap<String, JSONObject>()
        copy?.answer?.getJSONArray("drives")?.let { for (i in 0 until it.length()) it.getJSONObject(i).let { drive -> drives[drive.getString("id")] = drive } }
        for (drive in store.drivesAbove(copy?.answer?.getLong("through") ?: 0)) {
            val own = DriveHistory.reduce(drive)
            drives[drive.id] = drives[drive.id]?.let { DriveHistory.merge(it, own) } ?: own
        }
        val adapter = sortedMapOf<Long, JSONArray>()
        copy?.answer?.getJSONArray("adapter")?.let { for (i in 0 until it.length()) it.getJSONArray(i).let { row -> adapter[row.getLong(0)] = row } }
        for (reading in store.adapterReadings()) adapter[reading.ts] = reading.json()
        return start(copy)
            .put("drives", JSONArray(drives.values.sortedBy { it.getLong("from") }))
            .put("adapter", JSONArray(adapter.values))
            .toString()
    }

    override fun check(answer: JSONObject) {
        answer.getLong("through")
        val drives = answer.getJSONArray("drives")
        for (i in 0 until drives.length()) drives.getJSONObject(i).let {
            it.getString("id")
            // Adding it to itself reads every field that a later part of the drive would.
            if (i >= drives.length() - CHECKED) DriveHistory.merge(it, it)
            it.getLong("from")
            it.getLong("to")
        }
        val adapter = answer.getJSONArray("adapter")
        for (i in 0 until adapter.length()) adapter.getJSONArray(i).getLong(0)
    }

    private companion object {
        /** Only the newest drives can still get longer. */
        const val CHECKED = 40
    }
}
