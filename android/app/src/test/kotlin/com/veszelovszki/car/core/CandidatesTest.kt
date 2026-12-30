package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class CandidatesTest {
    private val request = Request(Ask.Query("7C0", "2129"), Tier.slow, Status.candidate, emptyList())
    private val day = 24 * 60 * 60_000L
    private val noon = 1_798_455_600_000L
    private val candidates = Candidates()
    private fun record(outcome: Outcome, at: Long = noon) = candidates.record(request, outcome, moving = false, "raw", at)
    private fun mayAsk(at: Long) = candidates.of(request).mayAsk(at)
    private val verdict get() = candidates.of(request).verdict

    @Test fun `silence counts only after several days`() {
        repeat(50) { record(Outcome.SILENT, noon + it * 1_000) }
        assertEquals(Verdict.open, verdict)
        record(Outcome.SILENT, noon + day)
        assertEquals(Verdict.open, verdict)
        assertTrue(mayAsk(noon + day))
        record(Outcome.SILENT, noon + 2 * day)
        assertEquals(Verdict.silent, verdict)
        assertFalse(mayAsk(noon + 8 * day))
        assertTrue("once a week it gets another chance", mayAsk(noon + 9 * day))
        record(Outcome.ANSWERED, noon + 9 * day)
        assertEquals(Verdict.answers, verdict)
    }

    @Test fun `few tries on many days aren't enough`() {
        repeat(5) { record(Outcome.SILENT, noon + it * day) }
        assertEquals(Verdict.open, verdict)
    }

    @Test fun `another adapter brings back what was silent, and keeps what the car said`() {
        fun request(command: String) = Request(Ask.Query("7E3", command), Tier.once, Status.candidate, emptyList())
        val stored = mutableListOf<Trial>()
        val all = Candidates(saveAll = { stored += it })
        repeat(9) { all.record(request("21F0"), Outcome.SILENT, false, "NO DATA", noon + it / 3 * day) }
        assertEquals(Verdict.silent, all.of(request("21F0")).verdict)
        all.record(request("21F1"), Outcome.SILENT, false, "NO DATA", noon)
        all.record(request("21F2"), Outcome.ANSWERED, false, "61F200", noon)
        all.record(request("21F2"), Outcome.DISTURBED, false, "?", noon)
        repeat(2) { all.record(request("21F3"), Outcome.REFUSED, false, "7F2112", noon) }
        repeat(3) { all.record(request("21F4"), Outcome.DISTURBED, false, "?", noon + it * day) }
        assertTrue(all.startOver())
        assertEquals(listOf(Trial("7E3 21F0"), Trial("7E3 21F1"), Trial("7E3 21F4")), listOf("21F0", "21F1", "21F4").map { all.of(request(it)) })
        assertEquals(Verdict.answers, all.of(request("21F2")).verdict)
        assertTrue(all.mayAsk(request("21F2"), noon))
        assertEquals(Verdict.refused, all.of(request("21F3")).verdict)
        assertEquals(5, stored.size)

        val broken = Candidates(listOf(Trial("7E3 21F0", silent = 2)), saveAll = { throw android.database.SQLException("full") })
        assertFalse(broken.startOver())
        assertEquals(2, broken.of(request("21F0")).silent)
    }

    @Test fun `a second refusal is final`() {
        record(Outcome.REFUSED)
        assertTrue(mayAsk(noon))
        record(Outcome.REFUSED)
        assertEquals(Verdict.refused, verdict)
        assertFalse(mayAsk(noon + 100 * day))
    }

    @Test fun `trouble costs the rest of the day, and after three days it's over`() {
        record(Outcome.ANSWERED)
        record(Outcome.DISTURBED)
        assertFalse("even one that answers", mayAsk(noon + 1_000))
        assertTrue(mayAsk(noon + day))
        val other = Candidates()
        repeat(3) { other.record(request, Outcome.DISTURBED, true, "?", noon + it * day) }
        assertEquals(Verdict.disturbs, other.of(request).verdict)
        assertFalse(other.of(request).mayAsk(noon + 30 * day))
    }
}
