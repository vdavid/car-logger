package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Test

class RetryPaceTest {
    @Test fun `a bad setup retries fast a few times, an absent adapter ever slower`() {
        val pace = RetryPace()
        assertEquals(listOf(1_000L, 1_000, 1_000, 1_000, 5_000, 10_000), List(6) { pace.afterBadSetup() })
        pace.ready()
        assertEquals(1_000L, pace.afterBadSetup())
        assertEquals(listOf(5_000L, 10_000, 20_000, 40_000, 60_000, 60_000), List(6) { pace.afterNoConnection() })
    }
}
