package com.veszelovszki.car.core

import com.veszelovszki.car.elm.Cure
import com.veszelovszki.car.elm.Talk
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import kotlin.random.Random

@RunWith(RobolectricTestRunner::class)
class TunerTest {
    private val log = mutableListOf<String>()
    private var saved: String? = null
    private val random = Random(1)
    private fun tuner() = Tuner(saved, { log += it }) { saved = it }
    private val talks = Tuner.TALKS

    /** Asks until it has made up its mind, and returns how often that took another way to talk. */
    private fun Tuner.live(questions: Int, hits: (Talk) -> Double): Int = (1..questions).count { asked(150, random.nextDouble() < hits(talk)) }

    @Test fun `what works well from the start stays`() {
        val tuner = tuner()
        assertEquals(0, tuner.live(2_000) { if (it == talks[0]) 0.95 else 1.0 })
        assertEquals(talks[0], tuner.talk)
        assertTrue("$log", log.last().startsWith("The adapter works best with the header every time: "))
    }

    @Test fun `otherwise each gets its turn, and the best one stays, also after a restart`() {
        val tuner = tuner()
        tuner.live(1_500) { mapOf(talks[1] to 0.5, talks[3] to 0.7)[it] ?: 0.3 }
        assertEquals("$log", talks[3], tuner.talk)
        assertEquals("a line for each, and the result", talks.size + 1, log.size)
        log.clear()
        assertEquals(talks[3], tuner().talk)
        assertEquals(0, tuner().live(3_000) { 0.7 })
        assertEquals(emptyList<String>(), log)
    }

    @Test fun `another adapter starts from nothing, also after a restart`() {
        val tuner = tuner()
        tuner.live(1_500) { if (it == talks[3]) 0.7 else 0.3 }
        repeat(30) { tuner.cured(Cure.CLOSE, true) }
        tuner.startOver()
        assertEquals(talks[0], tuner.talk)
        assertEquals(tuner().cures(), tuner.cures())
        log.clear()
        assertEquals(talks[0], tuner().talk)
        assertEquals(emptyList<String>(), log)
        assertEquals(0, tuner.live(400) { 0.95 })
    }

    @Test fun `a hopeless one doesn't get its whole minute`() {
        val tuner = tuner()
        tuner.live(200) { 0.6 }
        assertEquals(talks[1], tuner.talk)
        assertTrue(tuner.live(45) { 0.05 } == 1)
        assertEquals(talks[2], tuner.talk)
    }

    @Test fun `when the best one gets bad, it starts over`() {
        val tuner = tuner()
        tuner.live(300) { 0.95 }
        tuner.live(500) { 0.2 }
        assertTrue("$log", log.any { "trying other ways" in it })
        assertFalse(tuner.talk == talks[0])
    }

    @Test fun `going without spaces has to be far better, since it costs most questions`() {
        val tuner = tuner()
        tuner.live(1_600) { if (it.spaces) 0.3 else 0.85 }
        assertTrue("$log", tuner.talk.spaces)
        saved = null
        val other = tuner()
        other.live(1_600) { if (it.spaces) 0.02 else 0.85 }
        assertFalse("$log", other.talk.spaces)
    }

    @Test fun `it learns what helps a deaf adapter, and stops when nothing does`() {
        val tuner = tuner()
        val used = (1..100).map { tuner.cure().also { cure -> tuner.cured(cure, cure == Cure.CLOSE) } }
        assertTrue("$used", used.toSet() == Cure.entries.toSet() && used.takeLast(50).count { it == Cure.CLOSE } >= 45)
        val other = tuner()
        repeat(100) { other.cure().let { other.cured(it, false) } }
        assertFalse(other.knowsCure())
        assertTrue(tuner.knowsCure())
    }

    @Test fun `an adapter that loses nothing gets the header only for another ECU, also after a restart`() {
        val tuner = tuner()
        assertEquals(1, tuner.live(1_500) { 1.0 })
        assertEquals("$log", Tuner.LEAN, tuner.talk)
        assertEquals(Tuner.LEAN, tuner().talk)
        // The car goes off, which costs a few.
        repeat(8) { assertFalse(tuner().asked(150, false)) }
        assertEquals(0, tuner().live(2_000) { 0.99 })
        // It goes deaf like the first one did, so the old way is back, and stays.
        val back = tuner()
        assertEquals(1, back.live(100) { if (it == Tuner.LEAN) 0.5 else 1.0 })
        assertEquals(talks[0], back.talk)
        assertEquals(0, tuner().live(2_000) { 1.0 })
    }

    @Test fun `a bad adapter never gets that try, and neither does one that turned out best among bad ones`() {
        assertEquals(0, tuner().live(3_000) { if (it == talks[0]) 0.95 else 1.0 })
        saved = null
        val bad = tuner()
        bad.live(1_600) { if (it == Tuner.LEAN) 0.7 else 0.3 }
        assertEquals(Tuner.LEAN, bad.talk)
        assertEquals(0, tuner().live(1_000) { 0.7 })
    }

    @Test fun `a file it can't read is no trouble`() {
        for (bad in listOf("", "nonsense", "{}", """{"talk": "x", "rate": 1}""", """{"talk": 5}""")) {
            saved = bad
            assertEquals(talks[0], tuner().talk)
        }
    }
}
