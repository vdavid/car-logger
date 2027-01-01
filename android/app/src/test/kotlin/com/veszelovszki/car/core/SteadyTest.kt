package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Test

class SteadyTest {
    private val steady = Steady()
    private val minute = 60_000L

    private fun shown(ts: Long, liters: Double) = steady.of(ts, listOf(Reading("fuel_l", num = liters))).single().num!!

    @Test fun `a jump doesn't show, and a lasting change does`() {
        val sloshing = listOf(30.0, 34.0, 29.5, 24.0, 30.5, 30.0)
        assertEquals(listOf(30.0, 30.0, 30.0, 29.5, 30.0, 30.0), sloshing.mapIndexed { i, liters -> shown(i * minute / 2, liters) })
        val lower = List(12) { shown(3 * minute + it * minute / 2, 20.0) }
        assertEquals("only what the car said", setOf(30.0, 29.5, 24.0, 20.0), setOf(29.5, 24.0) + lower)
        assertEquals(20.0, lower.last(), 0.0)
    }

    @Test fun `it starts over after a refuel, and after the clock was set back`() {
        repeat(5) { shown(it * minute, 8.0) }
        assertEquals(44.0, shown(8 * minute, 44.0), 0.0)
        assertEquals(20.0, shown(1 * minute, 20.0), 0.0)
    }

    @Test fun `it leaves everything else alone`() {
        val others = listOf(Reading("speed_kmh", num = 3.0), Reading("raw_x", text = "00", isRaw = true))
        assertEquals(others, steady.of(0, others))
        assertEquals(others, steady.of(1, others))
        shown(0, 10.0)
        assertEquals("each on its own", 50.0, steady.of(1, listOf(Reading("fuel_pct", num = 50.0))).single().num!!, 0.0)
    }
}
