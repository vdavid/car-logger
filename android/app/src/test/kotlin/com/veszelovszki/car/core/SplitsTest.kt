package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** A made-up lift: `parked` and `loose` share a code, `up` and `down` have their own, and a hook may or may not tell the first two apart. */
@RunWith(RobolectricTestRunner::class)
class SplitsTest {
    private val catalog = Catalog.parse(
        """{"version": 1, "requests": [
        {"header": "7E0", "command": "010D", "tier": "fast", "status": "standard", "signals": [${signal("speed_kmh")}]},
        {"header": "7E3", "command": "21F1", "tier": "quick", "status": "tried", "signals": [
            ${signal("lift", """, "map": {"0": "parked/loose", "1": "up", "2": "down"},
                "split": {"text": "parked/loose", "standing": "parked", "otherwise": "loose", "by": "hook", "says": "in"}""")}]},
        {"header": "7E3", "command": "21F2", "tier": "slow", "status": "tried", "signals": [${signal("hook", """, "map": {"5": "in", "3": "out"}""")}]}
        ]}""",
    )
    private val log = mutableListOf<String>()
    private var saved: String? = null
    private var splits = splits()
    private var now = 1_000_000L

    private fun splits() = Splits(catalog, saved, { log += it }) { saved = it }
    private fun signal(key: String, more: String = "") =
        """{"key": "$key", "bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0$more}"""

    private fun say(key: String, text: String? = null, num: Double? = null) =
        splits.took(now, listOf(Reading(key, num, text))).lastOrNull { it.reading.key == "lift" }?.reading?.text

    /** One round of questions, half a second apart. What the lift is said to be after each of the last two. */
    private fun round(kmh: Int, lift: String, hook: String?): Pair<String?, String?> {
        now += 500
        say("speed_kmh", num = kmh.toDouble())
        now += 500
        val first = say("lift", lift)
        now += 500
        return first to hook?.let { say("hook", it) }
    }

    /** What a hook that does what it's taken for says. */
    private fun prove(rounds: Int = 25) {
        repeat(3) { round(0, both, "in") }
        repeat(rounds) { round(50, "up", "out") }
    }

    private val both = "parked/loose"
    private val hook get() = catalog.requests.last()

    @Test fun `what isn't shared passes, and what is stays open until the second signal has proved itself`() {
        assertEquals("up", round(0, "up", "out").first)
        assertEquals(both to both, round(0, both, "in"))
        assertEquals(both to both, round(0, both, "out"))
    }

    @Test fun `a signal that never contradicts itself settles it, also after a restart`() {
        prove()
        round(0, both, "in")
        assertEquals("parked" to "parked", round(0, both, "in"))
        assertEquals("loose", round(0, both, "out").second)
        splits = splits()
        round(0, both, "in")
        assertEquals("parked", round(0, both, "in").first)
        assertTrue("$log", log.size == 1)
    }

    /** Someone pulls it by hand for each change, so standing still it looks just right. */
    @Test fun `one that means something else is found out on the road, and never believed again`() {
        repeat(3) { round(0, both, "in") }
        repeat(5) { round(0, "up", "out") }
        repeat(100) { i -> round(50, "up", if (i % 10 == 0) "out" else "in") }
        assertEquals(both to both, round(0, both, "in"))
        splits = splits()
        prove(100)
        assertEquals(both to both, round(0, both, "in"))
        assertEquals("a line for the first doubt isn't needed", 1, log.size)
    }

    @Test fun `one that never changes proves nothing`() {
        repeat(50) { round(50, "up", "out") }
        repeat(5) { round(0, both, "out") }
        assertEquals(both to both, round(0, both, "out"))
    }

    @Test fun `what only fits while slow or standing proves nothing either`() {
        repeat(3) { round(0, both, "in") }
        repeat(100) { round(0, "up", "out") }
        repeat(100) { round(10, "up", "out") }
        assertEquals(both to both, round(0, both, "in"))
    }

    @Test fun `who moves is never parked, whatever the second signal says`() {
        round(30, both, "in")
        assertEquals("the speed came in between two of them", "loose", round(30, both, "in").first)
        round(0, both, "in")
        assertEquals("it may be parked by now", both, round(0, both, "in").first)
        prove()
        round(0, both, "in")
        assertEquals("parked", round(0, both, "in").first)
        now += 500
        assertEquals("at once, without waiting for the next question", both, say("speed_kmh", num = 3.0))
    }

    @Test fun `an old answer settles nothing`() {
        prove()
        round(0, both, "in")
        // Up and back again, with the hook not asked since.
        round(0, "up", null)
        assertEquals(both, round(0, both, null).first)
        assertEquals("parked", round(0, both, "in").second)
        repeat(6) { round(0, both, null) }
        assertEquals("the hook's last word is too old", both, round(0, both, null).first)
        // Nor does an unknown speed.
        now += 20_000
        say("lift", both)
        assertEquals(both, say("hook", "in"))
    }

    @Test fun `the second one is asked often while it can settle something, and rarely once it's useless`() {
        assertEquals(Tier.medium, splits.tierOf(hook))
        prove()
        assertEquals(Tier.medium, splits.tierOf(hook))
        round(0, both, "in")
        assertEquals(Tier.quick, splits.tierOf(hook))
        repeat(3) { round(50, "up", "in") }
        assertEquals(Tier.slow, splits.tierOf(hook))
        assertEquals(null, splits.tierOf(catalog.speed))
    }

    @Test fun `another meaning in the catalog starts over, and a file it can't read is no trouble`() {
        prove()
        round(0, both, "in")
        saved = saved!!.replace("21F2", "21F3")
        splits = splits()
        assertEquals(both, round(0, both, "in").second)
        for (bad in listOf("", "nonsense", "{}", """{"lift": 5}""", """{"lift": {"by": 1}}""")) {
            saved = bad
            splits = splits()
            assertEquals(both, round(0, both, "in").second)
        }
        assertFalse(Splits(Catalog(catalog.requests.take(1))).took(now, listOf(Reading("speed_kmh", num = 1.0))).size != 1)
    }
}
