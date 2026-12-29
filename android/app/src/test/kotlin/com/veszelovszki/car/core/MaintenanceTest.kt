package com.veszelovszki.car.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.LocalDateTime
import java.time.ZoneId

@RunWith(RobolectricTestRunner::class) // For org.json
class MaintenanceTest {
    private val stockholm = ZoneId.of("Europe/Stockholm")
    private fun at(time: String, zone: ZoneId = stockholm) = LocalDateTime.parse(time).atZone(zone).toInstant().toEpochMilli()
    private fun tasks(vararg items: String) = Maintenance.tasks(JSONObject("""{"maintenance":[${items.joinToString()}]}"""))
    private fun item(id: String, tone: String, state: String = "ok", last: String = "2025-01-01") =
        """{"id":"$id","name":"$id change","state":"$state","tone":"$tone","last":{"on":"$last"}}"""

    private val now = at("2026-12-29T08:41")
    private val oil = tasks(item("oil", "bad", "overdue")).single()
    private fun Attention.ids() = dots.map { it.id }

    @Test fun `the CRM's tone makes a dot, and its state only makes it snoozable`() {
        val list = tasks(item("a", "bad"), item("b", "warn", "soon"), item("c", "calm", "overdue"), item("d", "calm"), "null", """{"tone":"bad"}""")
        assertEquals(listOf("a"), Maintenance.attention(list, emptyMap(), now).ids())
        assertEquals(listOf("a", "b", "c"), list.filter { it.isDue }.map { it.id })
        assertEquals("without an ID, the name does", "x", tasks("""{"name":"x","tone":"bad"}""").single().id)
        assertEquals(emptyList<Task>(), Maintenance.tasks(JSONObject("{}")))
    }

    @Test fun `one is named, several are counted`() {
        fun title(vararg items: String) = Maintenance.attention(tasks(*items), emptyMap(), now).title
        assertNull(title(item("b", "warn")))
        assertEquals("Oil change is due", title(item("oil", "bad"), item("b", "warn")))
        assertEquals("3 maintenance tasks are due", title(item("a", "bad"), item("b", "bad"), item("c", "bad")))
    }

    @Test fun `a snooze lasts until the same time tomorrow`() {
        val snoozes = mapOf("oil" to Maintenance.snooze(oil, now, stockholm))
        fun during(time: String) = Maintenance.attention(listOf(oil), snoozes, at(time))
        assertEquals(mapOf("oil" to at("2026-12-30T08:41")), during("2026-12-29T08:41").snoozed)
        assertEquals("over midnight", emptyList<String>(), during("2026-12-30T00:01").ids())
        assertEquals(at("2026-12-30T08:41"), during("2026-12-30T08:40").nextChange)
        assertEquals(listOf("oil"), during("2026-12-30T08:41").ids())
        assertNull(during("2026-12-30T08:41").nextChange)
    }

    @Test fun `the clocks change in between, and it's still the same time tomorrow`() {
        for ((from, to, hours) in listOf(Triple("2026-10-24T12:00", "2026-10-25T12:00", 25), Triple("2026-03-28T12:00", "2026-03-29T12:00", 23))) {
            val snooze = Maintenance.snooze(oil, at(from), stockholm)
            assertEquals(at(to), snooze.until)
            assertEquals(hours * 3_600_000L, snooze.until - at(from))
            assertEquals(1, Maintenance.attention(listOf(oil), mapOf("oil" to snooze), at(from)).snoozed.size)
        }
    }

    @Test fun `another time zone moves no snooze`() {
        val snooze = Maintenance.snooze(oil, now, stockholm)
        assertEquals(at("2026-12-30T16:41", ZoneId.of("Asia/Tokyo")), snooze.until)
    }

    @Test fun `a clock that was wrong can't silence anything for long`() {
        val snoozes = mapOf("oil" to Maintenance.snooze(oil, now, stockholm))
        fun ids(at: Long) = Maintenance.attention(listOf(oil), snoozes, at).ids()
        assertEquals("a small correction keeps it", emptyList<String>(), ids(now - 60_000))
        assertEquals("set back by days", listOf("oil"), ids(now - 3 * 86_400_000L))
        assertEquals("set ahead", listOf("oil"), ids(now + 3 * 86_400_000L))
    }

    @Test fun `done meanwhile, the snooze is moot`() {
        val snoozes = mapOf("oil" to Maintenance.snooze(oil, now, stockholm))
        fun snoozed(vararg items: String) = Maintenance.active(tasks(*items), snoozes, now + 1_000).keys
        assertEquals(setOf("oil"), snoozed(item("oil", "bad")))
        assertEquals("soon or overdue, it's the same task", setOf("oil"), snoozed(item("oil", "warn")))
        assertEquals(emptySet<String>(), snoozed(item("oil", "calm", last = "2026-12-29")))
        assertEquals("done, and due again", emptySet<String>(), snoozed(item("oil", "bad", last = "2026-12-29")))
        assertEquals("gone from the list", emptySet<String>(), snoozed())
    }

    @Test fun `snoozes survive a restart, and damage only forgets them`() {
        val snoozes = mapOf("a \"b\"" to Snooze(5, null), "ö" to Snooze(6, "2025-01-01"))
        assertEquals(snoozes, Maintenance.read(Maintenance.write(snoozes)))
        for (bad in listOf("", "[]", "{\"a\":1}", "{\"a\":{}}")) assertEquals(emptyMap<String, Snooze>(), Maintenance.read(bad))
    }

    @Test fun `the page gets IDs and times`() {
        val snoozed = Maintenance.attention(tasks(item("oil", "bad"), item("b", "bad")), mapOf("oil" to Maintenance.snooze(oil, now, stockholm)), now)
        assertEquals("""{"dots":["b"],"snoozed":{"oil":${at("2026-12-30T08:41")}}}""", snoozed.json())
    }
}
