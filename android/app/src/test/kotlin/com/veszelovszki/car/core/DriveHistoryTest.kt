package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

/** The same rules as the server's, by the same file. */
@RunWith(RobolectricTestRunner::class)
class DriveHistoryTest {
    private val golden = JSONObject(File("../../catalog/history-golden.json").readText())
    private val want = golden.getJSONObject("drive")
    private val points = golden.getJSONArray("samples").let { all ->
        List(all.length()) { i ->
            val sample = all.getJSONObject(i)
            sample.getString("key") to DriveSamples.Point(
                sample.getLong("ts"), if (sample.has("num")) sample.getDouble("num") else null, if (sample.has("text")) sample.getString("text") else null,
            )
        }
    }

    private fun reduce(points: List<Pair<String, DriveSamples.Point>>) = DriveHistory.reduce(
        DriveSamples(want.getString("id"), points.minOf { it.second.ts }, points.maxOf { it.second.ts }, points.groupBy({ it.first }, { it.second })),
    )

    /** Comparable, whatever the order of the fields. */
    private fun plain(value: Any?): Any? = when (value) {
        is JSONObject -> value.keys().asSequence().associateWith { plain(value.get(it)) }.toSortedMap()
        is JSONArray -> List(value.length()) { plain(value.get(it)) }
        is Number -> value.toLong()
        JSONObject.NULL -> null
        else -> value
    }

    @Test fun `a drive's record is the server's`() {
        val whole = DriveHistory.reduce(DriveSamples(want.getString("id"), want.getLong("from"), want.getLong("to"), points.groupBy({ it.first }, { it.second })))
        assertEquals(plain(want), plain(whole))
    }

    @Test fun `two parts of a drive add up to the whole, wherever it's cut`() {
        // What the current was doing looks across the cut.
        fun comparable(json: JSONObject) = JSONObject(json.toString()).also { copy ->
            copy.remove("from")
            copy.optJSONObject("blocks")?.let { blocks ->
                for (state in listOf("rest", "work", "charge")) blocks.remove(state)
                val rows = blocks.getJSONArray("answers")
                for (row in List(rows.length(), rows::getJSONArray) + blocks.getJSONArray("last")) for (i in 1..2) row.put(i, 0)
            }
        }.let(::plain)
        for (cut in 1 until points.size) {
            val merged = DriveHistory.merge(reduce(points.take(cut)), reduce(points.drop(cut)))
            assertEquals("cut at $cut", comparable(want), comparable(merged))
        }
    }

    @Test fun `the states add up too`() {
        val again = DriveHistory.merge(reduce(points), reduce(points)).getJSONObject("blocks")
        for (state in listOf("all", "rest", "work", "charge")) {
            val one = want.getJSONObject("blocks").getJSONObject(state)
            assertEquals(2 * one.getLong("n"), again.getJSONObject(state).getLong("n"))
            assertEquals(2 * one.getJSONArray("off").getLong(2), again.getJSONObject(state).getJSONArray("off").getLong(2))
        }
    }
}
