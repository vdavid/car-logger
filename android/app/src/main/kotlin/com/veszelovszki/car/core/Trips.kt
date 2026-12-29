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
    /** Counted from the air flow, as it is. The pump's factor comes on top when it's shown. */
    val fuelL: Double? = null,
    /** The km that [fuelL] is for. */
    val fuelKm: Double? = null,
    /** The counted km, and the liters until there. */
    val marks: List<Pair<Int, Double>> = emptyList(),
    val outsideC: Double? = null,
    val coolantStartC: Double? = null,
    val warmKm: Double? = null,
    val regenKwh: Double? = null,
    /** By the speed, like [fuelKm], whether the fuel was known or not. */
    val drivenKm: Double? = null,
) {
    /** For the page. Missing values stay missing. Without a [fuelFactor] there's nothing about fuel. */
    fun fields(isRunning: Boolean, fuelFactor: Double? = null): Map<String, Any> = listOfNotNull(
        "id" to id, "startedAt" to startedAt, if (isRunning) null else "endedAt" to lastAt,
        startKm?.let { "startKm" to it }, endKm?.let { "endKm" to it }, maxKmh?.let { "maxKmh" to it },
        "movingMs" to movingMs, "electricMs" to electricMs,
        socStart?.let { "socStart" to it }, socEnd?.let { "socEnd" to it },
        outsideC?.let { "outsideC" to it }, coolantStartC?.let { "coolantStartC" to it }, regenKwh?.let { "regenKwh" to it },
    ).toMap() + if (fuelFactor == null || fuelL == null || fuelKm == null) emptyMap() else listOfNotNull(
        "fuelL" to fuelL * fuelFactor, "fuelKm" to fuelKm, drivenKm?.let { "drivenKm" to it }, warmKm?.let { "warmKm" to it },
        "marks" to marks.map { (km, liters) -> listOf(km, liters * fuelFactor) },
    ).toMap()
}

/**
 * Adds readings to a trip's summary. Time counts only between two speeds at most [maxGapMs] apart, by the first of them. [burned] hears
 * of each counted stretch, with its km on the odometer. Without it, no fuel is counted: stored samples have too many holes for that.
 */
class TripMeter(
    summary: TripSummary,
    private val maxGapMs: Long = LIVE_GAP_MS,
    private val burned: ((km: Int, Burned) -> Unit)? = null,
) {
    @Volatile var summary = summary
        private set
    private var speed: Pair<Long, Double>? = null
    private var rpm: Pair<Long, Double>? = null
    private var current: Pair<Long, Double>? = null
    private val volts = HashMap<String, Double>()

    /** When the last stretch was counted. Null until one was, in this run. */
    @Volatile var countedAt: Long? = null
        private set
    private val fuel = FuelMeter(::count)

    /** The last odometer, and what was counted since. Before the first one, [unplaced] waits for it. */
    private var odometer: Double? = null
    private var sinceOdometer = 0.0
    private var unplaced = Burned(0.0, 0.0)
    private val drivenBefore = summary.drivenKm ?: 0.0

    /** Whether the fuel is known for nearly all of the way. What still waits for its air flow counts as known. */
    val isCounted get() = countedAt != null && (summary.fuelKm ?: 0.0) + fuel.waitingKm >= (summary.drivenKm ?: 0.0) * COUNTED

    /** Whether the air flow gets asked for. */
    var isAirAsked by fuel::isAsked

    fun answered(ts: Long) {
        summary = summary.copy(lastAt = ts)
    }

    fun read(ts: Long, reading: Reading) {
        val num = reading.num ?: return
        if (burned != null) also(ts, reading.key, num, reading)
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

    /** What only counts live: fuel, the start's temperatures, and what braking brings. */
    private fun also(ts: Long, key: String, num: Double, reading: Reading) {
        val isStart = ts - summary.startedAt in 0..START_MS
        when (key) {
            Store.ODOMETER -> {
                if (odometer == null && unplaced != Burned(0.0, 0.0)) burned?.invoke(num.toInt(), unplaced)
                odometer = num
                sinceOdometer = 0.0
            }
            "outside_c" -> if (isStart && summary.outsideC == null) summary = summary.copy(outsideC = num)
            "coolant_c" -> {
                if (isStart && summary.coolantStartC == null) summary = summary.copy(coolantStartC = num)
                val cold = (summary.coolantStartC ?: WARM_C) < WARM_C
                if (cold && num >= WARM_C && summary.warmKm == null) summary = summary.copy(warmKm = summary.fuelKm)
            }
            "hv_block_min_v", "hv_block_max_v", "hv_block_count" -> volts[key] = num
            "hv_current_a" -> regenerate(ts, num)
        }
        fuel.read(ts, reading)
        if (fuel.drivenKm > 0) summary = summary.copy(drivenKm = drivenBefore + fuel.drivenKm)
    }

    private fun count(ts: Long, more: Burned) {
        val old = summary
        val total = Burned(old.fuelL ?: 0.0, old.fuelKm ?: 0.0) + more
        val passed = MARKS.filter { it > (old.marks.lastOrNull()?.first ?: 0) && it <= total.km }
        summary = old.copy(fuelL = total.liters, fuelKm = total.km, marks = old.marks + passed.map { it to total.liters })
        countedAt = ts
        val base = odometer
        if (base == null) unplaced += more
        else {
            sinceOdometer += more.km
            burned?.invoke((base + sinceOdometer).toInt(), more)
        }
    }

    /** With the engine off and the car moving, what goes into the battery comes from the wheels. */
    private fun regenerate(ts: Long, amps: Double) {
        val (since, before) = current ?: (ts to 0.0)
        current = ts to amps
        val moves = speed?.let { (at, kmh) -> kmh > 0 && ts - at in 0..FuelMeter.MAX_GAP_MS } == true
        val engineOff = rpm?.let { (at, turns) -> turns == 0.0 && ts - at in 0..FuelMeter.MAX_GAP_MS } == true
        if (before >= 0 || !moves || !engineOff || ts - since !in 1..FuelMeter.MAX_GAP_MS) return
        val (low, high, count) = listOf("hv_block_min_v", "hv_block_max_v", "hv_block_count").map(volts::get)
        val pack = if (low == null || high == null || count == null) NOMINAL_V else (low + high) / 2 * count
        summary = summary.copy(regenKwh = (summary.regenKwh ?: 0.0) - before * pack * (ts - since) / 3.6e9)
    }

    companion object {
        /** Where a trip's consumption can be compared with others after the same way. */
        val MARKS = listOf(1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200)
        private const val COUNTED = 0.9

        private const val START_MS = 180_000L
        private const val WARM_C = 60.0
        private const val NOMINAL_V = 201.6

        /** After this the car counts as silent. */
        const val LIVE_GAP_MS = 10_000L

        /** Stored samples skip what didn't change, for up to about a minute. */
        const val STORED_GAP_MS = 65_000L
    }
}
