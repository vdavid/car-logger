package com.veszelovszki.car.elm

/**
 * What the adapter lets through while it listens: every ID that equals [id] in the bits set in [mask]. `ATCF` and `ATCM` carry them as three hex digits, and if an adapter
 * lost what's ahead of those, the first two or the last two could be taken for a service. So only [isSafe] ones exist, and [CommandGate] has the same rule.
 */
data class Filter(val id: Int, val mask: Int) {
    /** How many IDs get through. */
    val size get() = 1 shl (ALL and mask.inv()).countOneBits()

    operator fun contains(other: Int) = other and mask == id and mask

    /** Two filters for what this one lets through, each with less of it. Null if there are none. */
    fun halves(): Pair<Filter, Filter>? = (10 downTo 0).map { 1 shl it }.filter { it and mask == 0 }.mapNotNull { bit ->
        val low = around(id and bit.inv(), mask or bit) ?: return@mapNotNull null
        val high = around(id or bit, mask or bit) ?: return@mapNotNull null
        if (maxOf(low.size, high.size) < size) low to high else null
    }.minByOrNull { (low, high) -> low.size + high.size }

    companion object {
        private const val ALL = 0x7FF

        /** From here on it's the answers to diagnostic questions, which may be personal. */
        const val DIAGNOSTICS = 0x700

        /**
         * Services that only read, and numbers that are none. 20 ends a session that nobody here ever starts, and 3F is reserved. From 40 on it's answers. All others start,
         * stop, change, or clear something, or may.
         */
        private val harmless = setOf(0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0A, 0x21, 0x22, 0x00, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x20, 0x3F) + (0x40..0xFF)

        /** Whether three hex digits stay harmless when any run ahead of or among them gets lost. A lone digit asks for nothing. */
        fun isSafe(digits: Int) = digits in 0..ALL && digits shr 4 in harmless && digits and 0xFF in harmless

        /**
         * The smallest one that lets through all that equal [id] in the bits of [mask]: some bits more may be left open, and bits that don't count
         * may have any value. It never reaches the diagnostic answers.
         */
        fun around(id: Int, mask: Int): Filter? {
            var best: Filter? = null
            // All ways to leave more bits open.
            var subset = mask
            while (true) {
                val size = 1 shl (ALL and subset.inv()).countOneBits()
                if (isSafe(subset) && (best == null || size < best.size) && (id or (ALL and subset.inv())) < DIAGNOSTICS) {
                    val open = ALL and subset.inv()
                    // Whatever is in the open bits, the adapter doesn't look at it.
                    var value = open
                    while (true) {
                        val candidate = id and subset or value
                        if (isSafe(candidate)) best = Filter(candidate, subset)
                        if (value == 0) break
                        value = value - 1 and open
                    }
                }
                if (subset == 0) return best
                subset = subset - 1 and mask
            }
        }

        /** [size] IDs from [base] on, a power of two that [base] is a multiple of. */
        fun ofGroup(base: Int, size: Int) = around(base, ALL + 1 - size)
    }
}
