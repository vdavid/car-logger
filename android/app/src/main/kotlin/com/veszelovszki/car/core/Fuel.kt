package com.veszelovszki.car.core

import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.util.concurrent.ConcurrentSkipListMap

/** What the engine burned on a stretch of the way. */
data class Burned(val liters: Double, val km: Double) {
    operator fun plus(other: Burned) = Burned(liters + other.liters, km + other.km)
}

/** A fueling of the CRM's that says at which km it was. */
data class Refuel(val on: String, val km: Int, val liters: Double)

/**
 * Turns the air that the engine takes in into liters. docs/specs/fuel-counter.md has the formula, and how good it is.
 *
 * The air flow comes every ten seconds or so, since the adapter has no time for more, and rpm every second. So this remembers how much
 * air one turn takes, which changes less than the flow, and lets rpm say how many turns there were. After a start, a stretch waits for
 * the first air flow. With the engine at 0 rpm it's no fuel, and needs no air flow.
 *
 * What can't be known isn't counted, neither the liters nor the km. Never a guess. And the km on the battery count only while those with
 * the engine would too: alone, they'd look like driving for free.
 */
class FuelMeter(private val counted: (ts: Long, Burned) -> Unit) {
    private class Read(val ts: Long, val num: Double)

    private var speed: Read? = null
    private var rpm: Read? = null
    private var lambda: Read? = null

    /** Grams of air a second for each rpm. */
    private var airPerRpm: Read? = null

    /** What waits for the next air flow. Its liters are for an [airPerRpm] of 1. */
    private var waiting: Burned? = null
    private var waitingSince = 0L
    private var waitingUntil = 0L

    /** Whether the air flow gets asked for at all. While it rests, nothing counts. */
    var isAsked = true
        set(value) {
            field = value
            if (!value) lose()
        }

    /** A stretch with the engine got lost, so the battery's km wait for the next air flow. */
    private var lostSome = false

    /** What isn't decided yet. */
    val waitingKm get() = waiting?.km ?: 0.0

    /** By the speed, whether the fuel was known or not. */
    var drivenKm = 0.0
        private set

    fun read(ts: Long, reading: Reading) {
        val num = reading.num ?: return
        when (reading.key) {
            "rpm" -> rpm = Read(ts, num)
            "lambda_commanded" -> lambda = Read(ts, num)
            "maf_g_s" -> air(ts, num)
            "speed_kmh" -> {
                speed?.let { step(it, ts) }
                speed = Read(ts, num)
            }
        }
    }

    private fun air(ts: Long, gramsPerSecond: Double) {
        val turns = rpm?.takeIf { ts - it.ts in 0..FRESH_MS }?.num ?: return
        val next = gramsPerSecond / turns
        if (turns < RUNNING_RPM || next !in PLAUSIBLE) return
        if (!isAsked) return
        settle(next)
        lostSome = false
        airPerRpm = Read(ts, next)
    }

    private fun step(from: Read, ts: Long) {
        val ms = ts - from.ts
        if (ms !in 1..MAX_GAP_MS) return
        val km = from.num * ms / HOUR_MS
        drivenKm += km
        val turns = rpm?.takeIf { ts - it.ts in 0..MAX_GAP_MS }?.num ?: return
        if (!isAsked) return
        if (turns == 0.0) {
            // It ran too shortly to get an air flow of its own, so the last one has to do.
            val last = airPerRpm
            if (last != null && !lostSome) settle(last.num) else lose()
            if (!lostSome) counted(ts, Burned(0.0, km))
            return
        }
        if (waiting != null && ts - waitingSince > WAIT_MS) lose()
        if (waiting == null) waitingSince = from.ts
        val mixture = lambda?.takeIf { ts - it.ts in 0..LAMBDA_MS && it.num in 0.6..1.4 }?.num ?: 1.0
        waiting = (waiting ?: Burned(0.0, 0.0)) + Burned(turns * LITERS_PER_HOUR / mixture * ms / HOUR_MS, km)
        waitingUntil = ts
        airPerRpm?.takeIf { ts - it.ts in 0..WAIT_MS }?.let { settle(it.num) }
    }

    private fun lose() {
        if (waiting != null) lostSome = true
        waiting = null
    }

    private fun settle(air: Double) {
        waiting?.let { counted(waitingUntil, Burned(it.liters * air, it.km)) }
        waiting = null
    }

    companion object {
        /**
         * Liters an hour for each gram of air a second: 3600 s, over 14.1 g of air for a gram of E10, which weighs 748 g per liter.
         * Not corrected by the fuel trims: nobody can tell if they fix the air meter or the injectors.
         */
        const val LITERS_PER_HOUR = 3600 / (14.1 * 748)
        private const val HOUR_MS = 3_600_000.0
        private const val RUNNING_RPM = 400
        private const val FRESH_MS = 2_500L
        const val MAX_GAP_MS = 5_000L

        /** The air of one turn holds this long, and a stretch without it waits as long. */
        private const val WAIT_MS = 25_000L
        private const val LAMBDA_MS = 30_000L

        /** 1.8 liters can take in 0.018 g/s for each rpm, and an engine that turns takes at least a tenth of that. Else rpm was from before a start. */
        private val PLAUSIBLE = 0.0018..0.02
    }
}

/** What was burned on each km of the odometer. So a tank starts at the km of its refuel, even if nobody noticed it until days later. */
class FuelBook(known: Map<Int, Burned>) {
    private val perKm = ConcurrentSkipListMap(known)

    /** By the last list of refuels, since that changes rarely, and this gets asked five times a second. */
    @Volatile private var checked: Pair<List<Refuel>, Check>? = null

    /** [factor] is what the pump makes of the counted liters. */
    data class Check(val factor: Double, val isChecked: Boolean)
    data class Tank(val on: String, val km: Int, val counted: Burned)

    /** The air flow was there once. Without it, only the km without an engine would count, and look like driving for free. */
    @Volatile var hasSource = known.values.any { it.liters > 0 }
        private set

    fun add(km: Int, burned: Burned): Burned {
        if (burned.liters > 0) hasSource = true
        return perKm.merge(km, burned, Burned::plus)!!
    }

    /** From [from] up to [until], without it. */
    private fun sum(from: Int, until: Int) = perKm.subMap(from, until).values.fold(Burned(0.0, 0.0), Burned::plus)

    /**
     * Compares each full tank with what went in at its end. Nobody says whether it was filled up, so one number proves nothing: of the
     * last five, most have to agree, and at least two.
     */
    fun check(refuels: List<Refuel>): Check {
        checked?.let { (list, check) -> if (list === refuels) return check }
        val factors = refuels.sortedBy { it.km }.zipWithNext().mapNotNull { (from, to) ->
            val burned = sum(from.km, to.km)
            val km = to.km - from.km
            if (km < LEAST_TANK_KM || burned.km < km * COUNTED || burned.liters <= 0) return@mapNotNull null
            (to.liters / (burned.liters * km / burned.km)).takeIf { it in BELIEVABLE }
        }.takeLast(5).sorted()
        val agreeing = factors.map { low -> factors.filter { it in low..low * AGREEING } }.maxByOrNull { it.size }.orEmpty()
        val check = if (agreeing.size < 2 || agreeing.size * 2 <= factors.size) Check(1.0, false) else Check(agreeing.average(), true)
        checked = refuels to check
        return check
    }

    /** Since the last refuel. Null when nobody knows its km. */
    fun tank(refuels: List<Refuel>, odometer: Int): Tank? {
        val last = refuels.maxByOrNull { it.km } ?: return null
        if (last.km > odometer) return null
        return Tank(last.on, odometer - last.km, sum(last.km, Int.MAX_VALUE))
    }

    private companion object {
        const val LEAST_TANK_KM = 150
        const val COUNTED = 0.9
        val BELIEVABLE = 0.8..1.25

        /** The highest over the lowest. Nozzles stop a liter apart, and the count isn't perfect. */
        const val AGREEING = 1.06
    }
}

/**
 * The CRM's fuelings, for the tank and the check. When the newest has no real km, there are none at all: an older one would pass for the
 * last refuel.
 */
fun refuelsOf(fuelings: List<Fueling>): List<Refuel> {
    val sorted = fuelings.filter { fueling ->
        try { LocalDate.parse(fueling.on); true } catch (_: DateTimeParseException) { false }
    }.sortedBy { it.on }
    if (sorted.lastOrNull()?.km == null) return emptyList()
    // A gap in the middle ends the chain: the tank across it would miss a refuel's liters.
    return sorted.takeLastWhile { it.km != null }.map { Refuel(it.on, it.km!!, it.liters) }
}

/** [km] is null when the CRM doesn't know it, or only guessed. */
data class Fueling(val on: String, val km: Int?, val liters: Double)
