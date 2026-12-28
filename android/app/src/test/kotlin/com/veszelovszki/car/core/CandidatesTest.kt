package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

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
