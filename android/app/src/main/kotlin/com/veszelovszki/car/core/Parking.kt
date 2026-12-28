package com.veszelovszki.car.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot

/** Where the phone was. [mono] is on [Clock.mono]'s scale. */
data class Fix(val lat: Double, val lon: Double, val accuracyM: Double, val mono: Long) {
    override fun toString() = "a fix, good to ${accuracyM.toInt()} m" // Coordinates never reach a log.
}

/** The car is somewhere within [radiusM] of it. */
data class Spot(val lat: Double, val lon: Double, val radiusM: Double) {
    override fun toString() = "a spot, good to ${radiusM.toInt()} m"
}

/** What survives the process. [isStill]: the car stood when last heard, so if nothing follows, it's parked. */
data class ParkingRecord(val parkedAt: Long? = null, val isStill: Boolean = false, val spot: Spot? = null)

interface Locator {
    /** Reports fixes for at most [forMs]. Without permission it reports none. Replaces an earlier call. */
    fun listen(forMs: Long, onFix: (Fix) -> Unit)
    fun stop()
}

/**
 * Finds out where and when the car got parked. Nobody announces the end of a drive, so every slow moment may be it: the
 * phone looks for its own location in short bursts while the car slows down and stands, and for a minute after the car is gone.
 *
 * A fix gets worse in two ways, and [Spot.radiusM] grows with both: the car drives on (into a garage, where there are no
 * new fixes), or the phone walks away from it. The best one stays.
 *
 * Only a car that stood still can be parked. One that's lost on the road leaves nothing behind.
 */
class Parking(
    private val clock: Clock,
    private val locator: Locator,
    saved: ParkingRecord,
    lastAnswerAt: Long,
    private var lastKm: Double?,
    private val save: (ParkingRecord) -> Unit,
    private val changed: () -> Unit = {},
) {
    data class Parked(val at: Long, val spot: Spot?)

    /** Null while the car answers, and when nobody knows. */
    @Volatile var parked: Parked? = null
        private set

    private var parkedAt: Long? = null
    private var spot: Spot? = null
    private var live = false

    /** The last speed, in km/h, and when. */
    private var speed: Double? = null
    private var speedMono = 0L
    private var speedWall = 0L

    private var wasFast = false
    private var lookedHere = false
    private var listenedAt = Long.MIN_VALUE / 2
    private var listeningUntil = Long.MIN_VALUE / 2

    /** Driven since [lastKm] was read. */
    private var meters = 0.0
    private var checkKm = false
    private var spotIsFromThisDrive = false

    /** When the car went away, and whether that was the adapter's word only. */
    private var goneMono: Long? = null
    private var wasLost = false

    init {
        // Without a parking time, the process ended while the car stood there. Nothing came after that.
        parkedAt = saved.parkedAt ?: lastAnswerAt.takeIf { saved.isStill && it > 0 }
        spot = saved.spot.takeIf { parkedAt != null }
        publish()
    }

    /** The car answers. It may well be the same place: someone only switched it on. */
    @Synchronized
    fun live() {
        if (live) return
        stopListening()
        live = true
        goneMono = null
        speed = null
        wasFast = false
        lookedHere = false
        checkKm = true
        spotIsFromThisDrive = false
        if (parkedAt == null) spot = null
        parked = null
        changed()
    }

    @Synchronized
    fun speed(kmh: Double) {
        if (!live) return
        val now = clock.mono()
        val before = speed
        // By the faster of the two, so the radius is never too small.
        if (before != null) drove(maxOf(before, kmh) / 3.6 * (now - speedMono) / 1_000)
        speed = kmh
        speedMono = now
        speedWall = clock.wall()
        if (kmh > 0) {
            lookedHere = false
            if (kmh >= FAST_KMH) wasFast = true
            if (before == 0.0 || parkedAt != null) {
                parkedAt = null
                keep(isStill = false)
            }
        } else if (before != 0.0) {
            keep(isStill = true)
        }
        look(kmh, now)
    }

    private fun drove(more: Double) {
        meters += more
        spot = spot?.let { it.copy(radiusM = it.radiusM + more) }?.takeIf { it.radiusM <= MAX_RADIUS_M }
    }

    private fun look(kmh: Double, now: Long) {
        val isListening = now < listeningUntil
        val needsOne = spot.let { it == null || it.radiusM > GOOD_M }
        when {
            isListening -> if (kmh >= FAST_KMH || kmh == 0.0 && !needsOne) stopListening()
            kmh == 0.0 -> if (needsOne && !lookedHere) {
                lookedHere = true
                listen(BURST_MS)
            }
            kmh < SLOW_KMH && wasFast && now - listenedAt >= BURST_EVERY_MS -> listen(BURST_MS)
        }
    }

    /** An accepted one. If the car gained more than we saw it drive, it was away without the phone. */
    @Synchronized
    fun odometer(km: Double) {
        val gained = lastKm?.let { km - it } ?: 0.0
        if (live && checkKm && gained > meters * 1.2 / 1_000 + ODOMETER_SLACK_KM) {
            if (!spotIsFromThisDrive) spot = null
            parkedAt = null
            keep(isStill = speed == 0.0)
        }
        checkKm = false
        lastKm = km
        meters = 0.0
    }

    /**
     * The car stopped answering. With [wasLost] only the adapter is gone, which happens on the road too: at a red light it
     * looks like parking, until the phone moves on faster than anyone walks.
     */
    @Synchronized
    fun gone(wasLost: Boolean) {
        if (!live) return
        live = false
        this.wasLost = wasLost
        stopListening()
        if (speed.let { it == null || it > 0 }) {
            // Without a single speed, whatever we knew before still holds.
            if (speed != null) forget()
            return publish()
        }
        goneMono = speedMono
        if (parkedAt == null) parkedAt = speedWall
        keep(isStill = true)
        publish()
        if (wasLost || spot.let { it == null || it.radiusM > GOOD_M }) listen(AFTER_MS)
    }

    @Synchronized
    private fun located(fix: Fix) {
        val now = clock.mono()
        if (now >= listeningUntil || now - fix.mono > FRESH_MS) return
        val gone = goneMono
        if (live) atTheCar(fix, now) else if (gone != null) nearTheCar(fix, maxOf(0, fix.mono - gone) / 1_000.0)
    }

    private fun atTheCar(fix: Fix, now: Long) {
        val old = spot
        val since = (speed ?: 0.0) / 3.6 * maxOf(0, now - fix.mono) / 1_000
        val new = Spot(fix.lat, fix.lon, fix.accuracyM + since)
        if (new.radiusM > MAX_RADIUS_M) return
        // The newer one wins when both are good, and when they can't both be right.
        if (old != null && new.radiusM > maxOf(old.radiusM, GOOD_M) && distance(old, new) <= old.radiusM + new.radiusM) return
        spot = new
        spotIsFromThisDrive = true
        if (speed != 0.0) return
        keep(isStill = true)
        if (new.radiusM <= GOOD_M) stopListening()
    }

    private fun nearTheCar(fix: Fix, seconds: Double) {
        val old = spot
        val new = Spot(fix.lat, fix.lon, fix.accuracyM + seconds * WALK_M_PER_S)
        if (wasLost && old != null && distance(old, new) > old.radiusM + new.radiusM + RIDE_M) {
            stopListening()
            forget()
            return publish()
        }
        if (new.radiusM <= MAX_RADIUS_M && (old == null || new.radiusM < old.radiusM)) {
            spot = new
            keep(isStill = true)
            publish()
        }
        // Whoever walks on only gets further away.
        if (!wasLost && spot.let { it != null && it.radiusM <= seconds * WALK_M_PER_S + BEST_FIX_M }) stopListening()
    }

    private fun forget() {
        parkedAt = null
        spot = null
        keep(isStill = false)
    }

    private fun publish() {
        parked = parkedAt?.let { Parked(it, spot) }
        changed()
    }

    private fun keep(isStill: Boolean) = save(ParkingRecord(parkedAt, isStill, spot))

    private fun listen(forMs: Long) {
        listenedAt = clock.mono()
        listeningUntil = listenedAt + forMs
        locator.listen(forMs, ::located)
    }

    private fun stopListening() {
        if (clock.mono() < listeningUntil) locator.stop()
        listeningUntil = Long.MIN_VALUE / 2
    }

    companion object {
        /** A crawl through a parking lot or up to a garage. */
        private const val SLOW_KMH = 15.0
        private const val FAST_KMH = 25.0
        private const val BURST_MS = 30_000L
        private const val BURST_EVERY_MS = 60_000L
        private const val AFTER_MS = 60_000L

        /** As good as phones get between houses. */
        private const val GOOD_M = 15.0
        private const val BEST_FIX_M = 3.0
        private const val MAX_RADIUS_M = 500.0
        private const val WALK_M_PER_S = 1.5
        private const val RIDE_M = 100.0
        private const val FRESH_MS = 5_000L

        /** Both readings are cut to whole kilometers. */
        private const val ODOMETER_SLACK_KM = 1.5

        /** Meters. Flat, which is plenty at this scale. */
        fun distance(a: Spot, b: Spot): Double {
            val perDegree = 6_371_000 * PI / 180
            val across = (b.lon - a.lon) * cos((a.lat + b.lat) / 2 * PI / 180)
            return hypot(across, b.lat - a.lat) * perDegree
        }
    }
}
