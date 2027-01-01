package com.veszelovszki.car.core

/**
 * The fuel sloshes: its reading jumps by liters within seconds on the road. So what's shown is the median of the last minutes, and the store keeps every reading as it
 * came. After a break, like a refuel, it starts over. Times are those of the readings. On the poller's thread.
 */
class Steady(private val keys: Set<String> = setOf("fuel_l", "fuel_pct")) {
    private val recent = HashMap<String, ArrayDeque<Pair<Long, Double>>>()

    /** [readings], with the steady values in place of those that jump. */
    fun of(ts: Long, readings: List<Reading>): List<Reading> = readings.map { reading ->
        val num = reading.num
        if (num == null || reading.key !in keys) return@map reading
        val values = recent.getOrPut(reading.key) { ArrayDeque() }
        // A clock that was set back starts over too.
        if (values.isNotEmpty() && ts - values.last().first !in 0..BREAK_MS) values.clear()
        values.addLast(ts to num)
        while (ts - values.first().first > OVER_MS) values.removeFirst()
        // The lower one of the middle two, so it's always something the car said.
        reading.copy(num = values.map { it.second }.sorted()[(values.size - 1) / 2])
    }

    private companion object {
        const val OVER_MS = 5 * 60_000L

        /** It's asked every minute, or every two when it's busy. */
        const val BREAK_MS = 150_000L
    }
}
