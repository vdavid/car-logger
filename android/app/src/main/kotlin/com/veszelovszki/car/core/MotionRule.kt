package com.veszelovszki.car.core

/**
 * `candidate` and uncatalogued commands run only while parked: the car's own speed answers were all 0 for the last ten seconds, with no
 * gap, up to now. Unknown counts as moving.
 */
class MotionRule(private val catalog: Catalog, private val clock: Clock) {
    private var stillSince: Long? = null
    private var lastRead = 0L

    @Synchronized
    fun speedRead(kmh: Double) {
        val now = clock.mono()
        if (kmh != 0.0) stillSince = null
        else if (stillSince == null || now - lastRead > MAX_GAP_MS) stillSince = now
        lastRead = now
    }

    @Synchronized
    fun speedLost() {
        stillSince = null
    }

    @Synchronized
    fun isParked(): Boolean {
        val since = stillSince ?: return false
        return clock.mono() - lastRead <= MAX_GAP_MS && lastRead - since >= PARKED_AFTER_MS
    }

    /** Null when the car may be asked. */
    fun refusal(header: String?, command: String): String? = when {
        command.startsWith("01") -> null
        catalog.requests.any { it.status != Status.candidate && it.ask == Ask.Query(header ?: "", command) } -> null
        isParked() -> null
        else -> "not tried on this car yet, and it hasn't read 0 km/h for the last 10 seconds"
    }

    private companion object {
        const val PARKED_AFTER_MS = 10_000
        const val MAX_GAP_MS = 3_000
    }
}
