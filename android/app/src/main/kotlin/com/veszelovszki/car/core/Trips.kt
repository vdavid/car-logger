package com.veszelovszki.car.core

/** The bridge's `TripSummary`, plus [lastAt], the car's last answer. */
data class TripSummary(
    val id: String,
    val startedAt: Long,
    val lastAt: Long,
    val startKm: Double? = null,
    val endKm: Double? = null,
    val maxKmh: Double? = null,
    val movingMs: Long = 0,
    val electricMs: Long = 0,
    val socStart: Double? = null,
    val socEnd: Double? = null,
) {
    /** For the page. Missing values stay missing. There's no `fuelL` until the car has a source to trust. */
    fun fields(isRunning: Boolean): Map<String, Any> = listOfNotNull(
        "id" to id, "startedAt" to startedAt, if (isRunning) null else "endedAt" to lastAt,
        startKm?.let { "startKm" to it }, endKm?.let { "endKm" to it }, maxKmh?.let { "maxKmh" to it },
        "movingMs" to movingMs, "electricMs" to electricMs,
        socStart?.let { "socStart" to it }, socEnd?.let { "socEnd" to it },
    ).toMap()
}

/** Adds readings to a trip's summary. Time counts only between two speeds at most [maxGapMs] apart, by the first of them. */
class TripMeter(summary: TripSummary, private val maxGapMs: Long = LIVE_GAP_MS) {
    @Volatile var summary = summary
        private set
    private var speed: Pair<Long, Double>? = null
    private var rpm: Pair<Long, Double>? = null

    fun answered(ts: Long) {
        summary = summary.copy(lastAt = ts)
    }

    fun read(ts: Long, reading: Reading) {
        val num = reading.num ?: return
        val old = summary
        when (reading.key) {
            "speed_kmh" -> {
                val (since, kmh) = speed ?: (ts to 0.0)
                val moved = if (kmh > 0 && ts - since in 1..maxGapMs) ts - since else 0
                val engineOff = rpm?.let { (at, turns) -> turns == 0.0 && ts - at in 0..maxGapMs } == true
                summary = old.copy(
                    maxKmh = maxOf(num, old.maxKmh ?: 0.0),
                    movingMs = old.movingMs + moved,
                    electricMs = old.electricMs + if (engineOff) moved else 0,
                )
                speed = ts to num
            }
            "rpm" -> rpm = ts to num
            Store.ODOMETER -> summary = old.copy(startKm = old.startKm ?: num, endKm = num)
            "hv_soc_pct" -> summary = old.copy(socStart = old.socStart ?: num, socEnd = num)
        }
    }

    companion object {
        /** After this the car counts as silent. */
        const val LIVE_GAP_MS = 10_000L

        /** Stored samples skip what didn't change, for up to about a minute. */
        const val STORED_GAP_MS = 65_000L
    }
}
