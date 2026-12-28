package com.veszelovszki.car.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MotionRuleTest {
    private val clock = FakeClock()
    private fun request(command: String, status: Status) = Request(Ask.Query("7E0", command), Tier.slow, status, emptyList())
    private val rule = MotionRule(
        Catalog(
            listOf(
                Request(Request.SPEED, Tier.fast, Status.standard, emptyList()), request("2101", Status.verified),
                request("2102", Status.tried), request("2103", Status.candidate),
            ),
        ),
        clock,
    )

    private fun still(seconds: Int) = repeat(seconds) { rule.speedRead(0.0); clock.pass(1_000) }

    @Test fun `parked takes ten seconds of zeros`() {
        assertFalse("unknown counts as moving", rule.isParked())
        still(10)
        assertFalse(rule.isParked())
        still(1)
        assertTrue(rule.isParked())
    }

    @Test fun `moving, a gap, a lost answer, and a stale reading all end it`() {
        still(11)
        rule.speedRead(1.0)
        assertFalse(rule.isParked())
        still(11)
        clock.pass(3_000)
        assertFalse("stale", rule.isParked())
        rule.speedRead(0.0)
        assertFalse("a gap starts the count over", rule.isParked())
        still(11)
        rule.speedLost()
        assertFalse(rule.isParked())
    }

    @Test fun `only candidates and strangers wait for a parked car`() {
        assertNull(rule.refusal(null, "010D"))
        assertNull(rule.refusal("7E0", "2101"))
        assertNull(rule.refusal("7E0", "2102"))
        assertNotNull(rule.refusal("7E0", "2103"))
        assertNotNull("another ECU's 2101", rule.refusal("7E2", "2101"))
        assertNotNull(rule.refusal(null, "2101"))
        assertNotNull(rule.refusal("7E0", "22F190"))
        assertNotNull(rule.refusal("7E0", "0902"))
        still(11)
        assertNull(rule.refusal("7E0", "2103"))
        assertNull(rule.refusal("7E0", "22F190"))
    }
}
