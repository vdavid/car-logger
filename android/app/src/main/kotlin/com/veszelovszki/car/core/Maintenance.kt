package com.veszelovszki.car.core

import com.veszelovszki.car.Json
import org.json.JSONException
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

/** One line of the CRM's maintenance list, as far as the dots care. */
data class Task(
    val id: String,
    val name: String,
    /** The CRM calls it overdue, by its tone. */
    val isBad: Boolean,
    /** Overdue or soon: the ones that can be snoozed. */
    val isDue: Boolean,
    /** When it was last done, as the CRM wrote it. */
    val lastDone: String?,
)

/** [lastDone] is the task's from back then: once it was done again, the snooze is about the past. */
data class Snooze(val until: Long, val lastDone: String?)

/** What deserves a dot. The app's icon, the notification, and the page all follow this. */
data class Attention(val dots: List<Task>, val snoozed: Map<String, Long>) {
    /** The notification's words. Null when there's nothing to say. */
    val title: String? get() = when (dots.size) {
        0 -> null
        1 -> "${dots[0].name.replaceFirstChar(Char::titlecase)} is due"
        else -> "${dots.size} maintenance tasks are due"
    }

    /** When a snooze runs out next. */
    val nextChange: Long? get() = snoozed.values.minOrNull()

    /** The bridge's `Attention`. */
    fun json() = Json.obj("dots" to dots.map { it.id }, "snoozed" to snoozed)
}

/** Decides what's due and what's snoozed. No clock and no storage in here. */
object Maintenance {
    /** A day is up to 25 hours long. A snooze with more left comes from a clock that was wrong, so it doesn't count. */
    private const val LONGEST_MS = (25 * 60 + 5) * 60_000L

    /** From the CRM's answer. An odd entry is left out, like on the page. */
    fun tasks(car: JSONObject): List<Task> {
        val items = car.optJSONArray("maintenance") ?: return emptyList()
        return (0 until items.length()).mapNotNull(items::optJSONObject).mapNotNull { item ->
            val name = item.optString("name").trim().ifEmpty { return@mapNotNull null }
            val tone = item.optString("tone")
            Task(
                id = item.optString("id").ifEmpty { name },
                name = name,
                isBad = tone == "bad",
                isDue = tone == "bad" || tone == "warn" || item.optString("state").let { it == "overdue" || it == "soon" },
                lastDone = item.optJSONObject("last")?.optString("on")?.ifEmpty { null },
            )
        }
    }

    fun attention(tasks: List<Task>, snoozes: Map<String, Snooze>, now: Long): Attention {
        val active = active(tasks, snoozes, now)
        return Attention(tasks.filter { it.isBad && it.id !in active }, active.mapValues { it.value.until })
    }

    /** The snoozes that still mean something. The others can be forgotten. */
    fun active(tasks: List<Task>, snoozes: Map<String, Snooze>, now: Long): Map<String, Snooze> {
        val due = tasks.filter { it.isDue }.associateBy { it.id }
        return snoozes.filter { (id, snooze) ->
            val task = due[id]
            task != null && task.lastDone == snooze.lastDone && snooze.until - now in 1..LONGEST_MS
        }
    }

    /** The same time tomorrow, by the clock on the wall, also when the clocks change in between. */
    fun snooze(task: Task, now: Long, zone: ZoneId) =
        Snooze(Instant.ofEpochMilli(now).atZone(zone).plusDays(1).toInstant().toEpochMilli(), task.lastDone)

    fun write(snoozes: Map<String, Snooze>): String =
        Json.obj(*snoozes.map { (id, it) -> id to mapOf("until" to it.until, "lastDone" to it.lastDone) }.toTypedArray())

    /** Damaged ones are forgotten: then something shows a dot too early, and nothing worse. */
    fun read(text: String): Map<String, Snooze> = try {
        val all = JSONObject(text)
        all.keys().asSequence().associateWith { id ->
            val one = all.getJSONObject(id)
            Snooze(one.getLong("until"), if (one.isNull("lastDone")) null else one.getString("lastDone"))
        }
    } catch (_: JSONException) {
        emptyMap()
    }
}
