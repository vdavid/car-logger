package com.veszelovszki.car.core

import android.database.Cursor
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import com.veszelovszki.car.Json
import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToLong

data class Sample(val seq: Long, val ts: Long, val trip: String, val key: String, val num: Double?, val text: String?) {
    fun toJson(): String = Json.obj(
        "seq" to seq, "ts" to ts, "trip" to trip, "key" to key, if (num != null) "num" to num else "text" to text,
    )
}

/**
 * A real reading of this car, from `android/local.settings`. A new database starts from it, so even its first odometer has
 * something to be checked against. Never uploaded.
 */
data class Baseline(val ts: Long, val km: Int)

data class Trip(val id: String, val startedAt: Long, val startKm: Double?)

/** The adapter's own voltmeter at [ts]. [sinceCarMs] is how long ago the car last answered, 0 if it was on, and [carMv] what the car itself said right after, if it was on. */
data class AdapterReading(val ts: Long, val mv: Long, val sinceCarMs: Long?, val carMv: Long?) {
    /** As a sample's text, see the server's `parseAdapter`. */
    fun text() = "$ts $mv ${sinceCarMs ?: "-"} ${carMv ?: "-"}"
    fun json() = JSONArray().put(ts).put(mv).put(sinceCarMs ?: JSONObject.NULL).put(carMv ?: JSONObject.NULL)
}

/**
 * Every sample, from the reading until the server confirmed it twice. A committed call survives a crash and a power cut.
 *
 * - `AUTOINCREMENT` hands out seqs in the same transaction as the sample, and never one it gave before, even after the
 *   rows are gone.
 * - The install's UUID lives in the same file, so a lost database can't restart the seqs under an old name.
 * - Android's own reaction to a damaged database is deleting it. Here it's set aside, and a new one starts.
 */
class Store private constructor(private val db: SQLiteDatabase, private val baseline: Baseline?, private val log: (String) -> Unit) : Closeable {
    val device: String

    /** Samples the server hasn't confirmed even once. */
    @Volatile var pending = 0L
        private set

    /** Samples the server refused, kept for a human. */
    @Volatile var refused = 0L
        private set
    @Volatile var trip: Trip? = null
        private set
    @Volatile var lastUpload: Long? = null
        private set

    @Volatile private var lastAnswer = 0L

    /** The last accepted one, also from earlier runs. */
    @Volatile private var odometer: Int? = null

    private var meter: TripMeter? = null
    private var isAirAsked = false
    private val book = FuelBook(storedFuel())

    /** The km whose sums aren't in the database yet. */
    private val unsavedKm = HashMap<Int, Burned>()
    @Volatile private var pastTrips = emptyList<TripSummary>()
    private var tripSavedAt = 0L

    private class Stored(val num: Double?, val text: String?, val ts: Long)

    /** Readings of the adapter that no sample has yet. */
    private var unsentAdapter = 0L

    /** The first adapter reading of this session, while the car's own may still follow. It counts only if the car was on already. */
    private class Check(val ts: Long, var wasOn: Boolean = false)
    private var check: Check? = null

    /** The last stored value of each key in this trip and process. */
    private val lastStored = HashMap<String, Stored>()

    init {
        transaction {
            write("INSERT OR IGNORE INTO state (id, device) VALUES (1, ?)", UUID.randomUUID().toString())
        }
        device = db.rawQuery("SELECT device, trip, trip_started_at, trip_start_km, last_answer, last_upload FROM state", null).use {
            it.moveToFirst()
            if (!it.isNull(1)) trip = Trip(it.getString(1), it.getLong(2), it.doubleOrNull(3))
            lastAnswer = it.getLong(4)
            lastUpload = if (it.isNull(5)) null else it.getLong(5)
            it.getString(0)
        }
        odometer = lastOdometer()?.second?.toInt()
        pending = count("SELECT COUNT(*) FROM samples WHERE confirmed_at IS NULL")
        refused = count("SELECT COUNT(*) FROM quarantine")
        unsentAdapter = count("SELECT COUNT(*) FROM adapter_volts WHERE sent = 0")
        val trips = storedTrips()
        pastTrips = trips.filter { it.id != trip?.id }
        meter = trip?.let { now -> meterFor(trips.find { it.id == now.id } ?: TripSummary(now.id, now.startedAt, lastAnswer, now.startKm)) }
    }

    private fun meterFor(summary: TripSummary) =
        TripMeter(summary) { km, burned -> unsavedKm[km] = book.add(km, burned) }.also { it.isAirAsked = isAirAsked }

    /** While nobody can ask for the air flow, no fuel counts. */
    @Synchronized
    fun airFlow(isAsked: Boolean) {
        isAirAsked = isAsked
        meter?.isAirAsked = isAsked
    }

    /**
     * The bridge's `fuel`. [refuels] come from the CRM. The running trip has none while too much of it is unknown, or while the car never
     * told its air flow.
     */
    fun fuel(refuels: List<Refuel>, isLive: Boolean): Map<String, Any>? {
        if (!book.hasSource) return null
        val (factor, isChecked) = book.check(refuels)
        val meter = meter
        // In this order: another thread counts, and each summary has at least what the one before had.
        val countedAt = meter?.takeIf { isLive && it.isCounted }?.countedAt
        val running = meter?.summary
        val at = odometer
        val tank = if (at == null) null else book.tank(refuels, at)
        return listOfNotNull(
            "checked" to isChecked,
            if (countedAt == null || running?.fuelL == null || running.fuelKm == null) null
            else "trip" to mapOf("liters" to running.fuelL * factor, "km" to running.fuelKm, "ts" to countedAt),
            tank?.let { "tank" to mapOf("on" to it.on, "km" to it.km, "countedKm" to it.counted.km, "liters" to it.counted.liters * factor) },
        ).toMap()
    }

    /** What the pump makes of the counted liters. Null while nothing was ever counted. */
    fun fuelFactor(refuels: List<Refuel>): Double? = if (book.hasSource) book.check(refuels).factor else null

    /** The newest trips, the newest first. */
    fun trips(): List<TripSummary> = (listOfNotNull(meter?.summary) + pastTrips).distinctBy { it.id }.take(MAX_TRIPS)

    /** Nobody has to notice the end of a trip: it's the one after which nothing came. */
    fun isRunning(summary: TripSummary, now: Long) = summary.id == trip?.id && abs(now - summary.lastAt) <= TRIP_GAP_MS

    /** The car answered, whatever it said. Starts a trip after five silent minutes. */
    @Synchronized
    fun answered(ts: Long) {
        check?.let { if (!it.wasOn) if (ts - it.ts in 0..ON_ALREADY_MS) {
            it.wasOn = true
            write("UPDATE adapter_volts SET since_car = 0 WHERE ts = ?", it.ts)
        } else check = null }
        val current = trip
        if (current == null || abs(ts - lastAnswer) > TRIP_GAP_MS) {
            val fresh = Trip(UUID.randomUUID().toString(), ts, null)
            val finished = meter?.summary
            transaction {
                finished?.let { save(db, it) }
                saveFuel()
                save(db, TripSummary(fresh.id, ts, ts))
                write(
                    "UPDATE state SET trip = ?, trip_started_at = ?, trip_start_km = NULL, last_answer = ?",
                    fresh.id, ts, ts,
                )
            }
            unsavedKm.clear()
            trip = fresh
            lastStored.clear()
            pastTrips = (listOfNotNull(finished) + pastTrips).take(MAX_TRIPS)
            meter = meterFor(TripSummary(fresh.id, ts, ts))
            tripSavedAt = ts
        }
        lastAnswer = ts
        meter!!.answered(ts)
    }

    /**
     * Stores what changed, and what wasn't stored in the last minute. All or nothing. Returns the readings to believe:
     * an odometer that broke its rule is stored as `odometer_km_rejected` and left out. [shown] has what the screens show of them ([Steady]), for the last values.
     */
    @Synchronized
    fun record(ts: Long, readings: List<Reading>, shown: List<Reading> = readings): List<Reading> {
        answered(ts)
        val current = trip!!
        val believed = readings.filter { it.key != ODOMETER || odometerFits(ts, it.num!!) }
        val due = readings
            .filter { it.isStored }
            .map { if (it in believed) it else it.copy(key = REJECTED_ODOMETER) }
            .filter { reading ->
                val last = lastStored[reading.key]
                last == null || last.num != reading.num || last.text != reading.text || abs(ts - last.ts) >= REPEAT_AFTER_MS
            }
        val meter = meter!!
        for (reading in believed) meter.read(ts, reading)
        if (due.isEmpty()) {
            // At a steady speed nothing gets stored for a minute, and a crash would cost the trip that much.
            if (abs(ts - tripSavedAt) >= SAVE_TRIP_MS) {
                transaction {
                    save(db, meter.summary)
                    saveFuel()
                }
                unsavedKm.clear()
                tripSavedAt = ts
            }
            return believed
        }

        val km = due.firstOrNull { it.key == ODOMETER }?.num
        compareAdapter(ts, due)
        // One that the car may still say something about waits for that.
        val adapter = if (unsentAdapter > 0 && check == null) adapterReadings("sent = 0") else emptyList()
        transaction {
            for (reading in adapter) {
                write("INSERT INTO samples (ts, trip, key, text) VALUES (?, ?, ?, ?)", ts, current.id, ADAPTER_VOLTS, reading.text())
                write("UPDATE adapter_volts SET sent = 1 WHERE ts = ?", reading.ts)
            }
            for (reading in due) {
                write(
                    "INSERT INTO samples (ts, trip, key, num, text) VALUES (?, ?, ?, ?, ?)",
                    ts, current.id, reading.key, reading.num, reading.text,
                )
                if (reading.key in LAST_VALUES) {
                    val last = shown.find { it.key == reading.key } ?: reading
                    write("INSERT OR REPLACE INTO last_values VALUES (?, ?, ?, ?)", last.key, ts, last.num, last.text)
                }
            }
            write("UPDATE state SET last_answer = ?", ts)
            save(db, meter.summary)
            saveFuel()
            if (km != null) {
                write("UPDATE state SET trip_start_km = ? WHERE trip_start_km IS NULL", km)
                // Keeps a day of accepted readings, and always the newest one before that.
                write("INSERT OR REPLACE INTO odometer (ts, km) VALUES (?, ?)", ts, km)
                write(
                    "DELETE FROM odometer WHERE ts < (SELECT MAX(ts) FROM odometer WHERE ts <= ?)", ts - DAY_MS,
                )
            }
        }
        // Only after the commit, so a failed write gets another try with the next reading.
        tripSavedAt = ts
        unsavedKm.clear()
        if (km != null) odometer = km.toInt()
        pending += due.size + adapter.size
        unsentAdapter -= adapter.size
        for (reading in due) lastStored[reading.key] = Stored(reading.num, reading.text, ts)
        if (km != null && current.startKm == null) trip = current.copy(startKm = km)
        return believed
    }

    /** What the adapter measured while the car was on. It goes into the running trip, and doesn't start, prolong, or keep one alive: the car said nothing. */
    @Synchronized
    fun measured(ts: Long, readings: List<Reading>) {
        val current = trip ?: return
        if (abs(ts - lastAnswer) > TRIP_GAP_MS) return
        transaction {
            for (reading in readings) {
                write("INSERT INTO samples (ts, trip, key, num, text) VALUES (?, ?, ?, ?, ?)", ts, current.id, reading.key, reading.num, reading.text)
                if (reading.key in LAST_VALUES) write("INSERT OR REPLACE INTO last_values VALUES (?, ?, ?, ?)", reading.key, ts, reading.num, reading.text)
            }
        }
        pending += readings.size
    }

    /** One sample as it is, whether it changed or not: for [Discovery]. Nothing before the first trip, since every sample belongs to one. */
    @Synchronized
    fun note(ts: Long, key: String, text: String) {
        val trip = trip ?: return
        write("INSERT INTO samples (ts, trip, key, text) VALUES (?, ?, ?, ?)", ts, trip.id, key, text)
        pending++
    }

    /** What the car says about its 12 V system soon after the adapter did, both while it was on, tells how far off the adapter is. */
    private fun compareAdapter(ts: Long, readings: List<Reading>) {
        val check = check ?: return
        val mv = readings.find { it.key == "system_12v" }?.num?.let { (it * 1_000).roundToLong() }
        if (ts - check.ts in 0..CHECK_MS) {
            if (mv == null) return
            // More apart than that, the car started to charge in between.
            write("UPDATE adapter_volts SET car_mv = ? WHERE ts = ? AND mv - ? BETWEEN -1500 AND 2000", mv, check.ts, mv)
        }
        this.check = null
    }

    /**
     * The adapter measures the 12 V battery by itself, also while the car sleeps. That's no answer of the car's, so it starts and prolongs no trip. It becomes a sample
     * with the car's next answer, since every sample belongs to a trip, and has its own time in its text.
     */
    @Synchronized
    fun adapterVolts(ts: Long, volts: Double, isFirst: Boolean) {
        val last = db.rawQuery("SELECT MAX(ts) FROM adapter_volts", null).use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }
        if (last != null && abs(ts - last) < ADAPTER_EVERY_MS) return
        write(
            "INSERT OR IGNORE INTO adapter_volts (ts, mv, since_car, sent) VALUES (?, ?, ?, 0)",
            ts, (volts * 1_000).roundToLong(), (ts - lastAnswer).takeIf { lastAnswer > 0 && it >= 0 },
        )
        unsentAdapter = count("SELECT COUNT(*) FROM adapter_volts WHERE sent = 0")
        check = if (isFirst) Check(ts) else null
    }

    /** All that this phone ever took, oldest first. */
    fun adapterReadings(where: String = "1"): List<AdapterReading> =
        db.rawQuery("SELECT ts, mv, since_car, car_mv FROM adapter_volts WHERE $where ORDER BY ts", null).use { row ->
            buildList {
                while (row.moveToNext()) add(
                    AdapterReading(row.getLong(0), row.getLong(1), if (row.isNull(2)) null else row.getLong(2), if (row.isNull(3)) null else row.getLong(3)),
                )
            }
        }

    /** The samples above [seq] that [DriveHistory] sums up, by drive. */
    fun drivesAbove(seq: Long): List<DriveSamples> {
        val spans = db.rawQuery("SELECT trip, MIN(ts), MAX(ts) FROM samples WHERE seq > $seq GROUP BY trip ORDER BY 2", null).use { row ->
            buildList { while (row.moveToNext()) add(Triple(row.getString(0), row.getLong(1), row.getLong(2))) }
        }
        val points = HashMap<String, HashMap<String, MutableList<DriveSamples.Point>>>()
        val keys = DriveHistory.KEYS.joinToString { "'$it'" }
        db.rawQuery("SELECT trip, key, ts, num, text FROM samples WHERE seq > $seq AND key IN ($keys) ORDER BY ts, seq", null).use { row ->
            while (row.moveToNext()) {
                points.getOrPut(row.getString(0), ::HashMap).getOrPut(row.getString(1), ::mutableListOf) +=
                    DriveSamples.Point(row.getLong(2), row.doubleOrNull(3), if (row.isNull(4)) null else row.getString(4))
            }
        }
        return spans.map { (trip, from, to) -> DriveSamples(trip, from, to, points[trip].orEmpty()) }
    }

    /** The self-tests' raw answers that are still on this phone, oldest first: when, the key, and the hex. The server has the others. */
    fun selfTestAnswers(): List<Triple<Long, String, String>> = db.rawQuery(
        "SELECT ts, key, text FROM samples WHERE key GLOB 'raw_7e0_06[0-9a-f][0-9a-f]' AND text IS NOT NULL ORDER BY ts, seq", null,
    ).use { row -> buildList { while (row.moveToNext()) add(Triple(row.getLong(0), row.getString(1), row.getString(2))) } }

    /** It never goes down, and never gains more than 700 km in a day, against every reading of the last day. */
    private fun odometerFits(ts: Long, km: Double): Boolean =
        db.rawQuery("SELECT ts, km FROM odometer", null).use { cursor ->
            while (cursor.moveToNext()) {
                val gained = km - cursor.getDouble(1)
                val days = maxOf(1.0, (ts - cursor.getLong(0)).toDouble() / DAY_MS)
                if (gained < 0 || gained > MAX_KM_A_DAY * days) {
                    log("Rejected an odometer of $km km, $gained km from an earlier reading")
                    return false
                }
            }
            true
        }

    /** The last accepted reading and its time, also from earlier runs. Null until this phone read one: the baseline isn't. */
    fun lastOdometer(): Pair<Long, Double>? =
        db.rawQuery("SELECT ts, km FROM odometer WHERE ts <> ${baseline?.ts ?: 0} ORDER BY km DESC, ts DESC LIMIT 1", null).use {
            if (it.moveToFirst()) it.getLong(0) to it.getDouble(1) else null
        }

    /** The newest value of each of [LAST_VALUES] and its time, also from earlier runs. The samples themselves leave the phone. */
    fun lastValues(): List<Pair<Long, Reading>> = db.rawQuery("SELECT ts, key, num, text FROM last_values", null).use { row ->
        buildList {
            while (row.moveToNext()) {
                add(row.getLong(0) to Reading(row.getString(1), row.doubleOrNull(2), if (row.isNull(3)) null else row.getString(3)))
            }
        }
    }

    /** Where the car is, as [Parking] last saw it. It stays on the phone: nothing here ever becomes a sample. */
    fun parking(): ParkingRecord = db.rawQuery("SELECT parked_at, still, lat, lon, radius_m FROM parking", null).use {
        if (!it.moveToFirst()) return ParkingRecord()
        ParkingRecord(
            if (it.isNull(0)) null else it.getLong(0), it.getInt(1) == 1,
            if (it.isNull(2)) null else Spot(it.getDouble(2), it.getDouble(3), it.getDouble(4)),
        )
    }

    @Synchronized
    fun save(parking: ParkingRecord) = with(parking) {
        write(
            "INSERT OR REPLACE INTO parking VALUES (1, ?, ?, ?, ?, ?)",
            parkedAt, if (isStill) 1 else 0, spot?.lat, spot?.lon, spot?.radiusM,
        )
    }

    /** When the car last answered. 0 before it ever did. */
    val lastAnswerAt: Long get() = lastAnswer

    /** The oldest samples the server never confirmed. */
    fun unconfirmed(limit: Int): List<Sample> = samples("confirmed_at IS NULL", emptyArray(), limit)

    /** The oldest samples whose first confirmation is at least an hour old at [now]. */
    @Synchronized
    fun confirmedOnce(limit: Int, now: Long): List<Sample> {
        // After the clock was set back, these would wait forever.
        write("UPDATE samples SET confirmed_at = ? WHERE confirmed_at > ?", now, now)
        return samples("confirmed_at <= ?", arrayOf((now - RESEND_AFTER_MS).toString()), limit)
    }

    private fun samples(where: String, arguments: Array<String>, limit: Int): List<Sample> = db.rawQuery(
        "SELECT seq, ts, trip, key, num, text FROM samples WHERE $where ORDER BY seq LIMIT $limit", arguments,
    ).use { row ->
        buildList {
            while (row.moveToNext()) {
                add(
                    Sample(
                        row.getLong(0), row.getLong(1), row.getString(2), row.getString(3), row.doubleOrNull(4),
                        if (row.isNull(5)) null else row.getString(5),
                    ),
                )
            }
        }
    }

    /** The server's first 200 covered exactly [samples]. */
    @Synchronized
    fun confirm(samples: List<Sample>, now: Long) {
        transaction {
            for (sample in samples) {
                write("UPDATE samples SET confirmed_at = ? WHERE seq = ? AND confirmed_at IS NULL", now, sample.seq)
            }
            write("UPDATE state SET last_upload = ?", now)
        }
        lastUpload = now
        pending = count("SELECT COUNT(*) FROM samples WHERE confirmed_at IS NULL")
    }

    /** The server's second 200 covered exactly [samples]. The only way a sample leaves the phone. */
    @Synchronized
    fun delete(samples: List<Sample>) = transaction {
        for (sample in samples) {
            write("DELETE FROM samples WHERE seq = ? AND confirmed_at IS NOT NULL", sample.seq)
        }
    }

    /** Moves one sample out of the way of the rest. */
    @Synchronized
    fun quarantine(sample: Sample, reason: String, now: Long) {
        transaction {
            write(
                "INSERT INTO quarantine SELECT seq, ts, trip, key, num, text, confirmed_at, ?, ? FROM samples WHERE seq = ?",
                reason, now, sample.seq,
            )
            write("DELETE FROM samples WHERE seq = ?", sample.seq)
        }
        pending = count("SELECT COUNT(*) FROM samples WHERE confirmed_at IS NULL")
        refused = count("SELECT COUNT(*) FROM quarantine")
    }

    private fun storedFuel(): Map<Int, Burned> = db.rawQuery("SELECT km, liters, counted_km FROM fuel_by_km", null).use { row ->
        buildMap { while (row.moveToNext()) put(row.getInt(0), Burned(row.getDouble(1), row.getDouble(2))) }
    }

    /** Whole sums, so writing one twice does no harm. Inside a transaction, and only after it may [unsavedKm] be emptied. */
    private fun saveFuel() {
        for ((km, sum) in unsavedKm) write("INSERT OR REPLACE INTO fuel_by_km VALUES (?, ?, ?)", km, sum.liters, sum.km)
    }

    private fun storedTrips(): List<TripSummary> = db.rawQuery(
        """SELECT id, started_at, last_at, start_km, end_km, max_kmh, moving_ms, electric_ms, soc_start, soc_end,
            fuel_l, fuel_km, marks, outside_c, coolant_start_c, warm_km, regen_kwh, driven_km FROM trips ORDER BY started_at DESC LIMIT $MAX_TRIPS""", null,
    ).use { row ->
        buildList {
            while (row.moveToNext()) {
                add(
                    TripSummary(
                        row.getString(0), row.getLong(1), row.getLong(2), row.doubleOrNull(3), row.doubleOrNull(4),
                        row.doubleOrNull(5), row.getLong(6), row.getLong(7), row.doubleOrNull(8), row.doubleOrNull(9),
                        row.doubleOrNull(10), row.doubleOrNull(11), marks(row.getString(12)), row.doubleOrNull(13), row.doubleOrNull(14),
                        row.doubleOrNull(15), row.doubleOrNull(16), row.doubleOrNull(17),
                    ),
                )
            }
        }
    }

    /** How the `candidate` requests did, see [Candidates]. */
    fun trials(): List<Trial> = db.rawQuery(
        """SELECT request, answered_still, answered_moving, refused, silent, silent_days, odd, disturbed, disturbed_days,
            last_silent_day, last_disturbed_day, last_at, last_raw FROM candidates""", null,
    ).use { row ->
        buildList {
            while (row.moveToNext()) {
                add(
                    Trial(
                        row.getString(0), row.getInt(1), row.getInt(2), row.getInt(3), row.getInt(4), row.getInt(5), row.getInt(6),
                        row.getInt(7), row.getInt(8), if (row.isNull(9)) null else row.getLong(9),
                        if (row.isNull(10)) null else row.getLong(10), row.getLong(11), row.getString(12),
                    ),
                )
            }
        }
    }

    @Synchronized
    fun save(trial: Trial) = with(trial) {
        write(
            "INSERT OR REPLACE INTO candidates VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            request, answeredStill, answeredMoving, refused, silent, silentDays, odd, disturbed, disturbedDays,
            lastSilentDay, lastDisturbedDay, lastAt, lastRaw,
        )
    }

    @Synchronized
    fun save(trials: List<Trial>) = transaction { trials.forEach(::save) }

    @Synchronized
    override fun close() = db.close()

    private fun transaction(block: () -> Unit) {
        db.beginTransaction()
        try {
            block()
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun write(sql: String, vararg values: Any?) = db.execSQL(sql, values)

    private fun count(sql: String) = db.rawQuery(sql, null).use {
        it.moveToFirst()
        it.getLong(0)
    }

    companion object {
        private fun Cursor.doubleOrNull(column: Int) = if (isNull(column)) null else getDouble(column)

        private const val VERSION = 5

        /** What the screens show without the car, with its age. The odometer has a table of its own. */
        val LAST_VALUES = setOf(
            "hv_soc_pct", "fuel_l", "fuel_pct", "fault_codes", "fault_count", "mil", "since_codes_cleared_km",
            "battery_12v", "hv_block_min_v", "hv_block_max_v", "hv_block_count",
        )
        private const val MAX_TRIPS = 200
        private const val SAVE_TRIP_MS = 10_000L
        const val ODOMETER = "odometer_km"
        const val REJECTED_ODOMETER = "odometer_km_rejected"
        const val ADAPTER_VOLTS = "adapter_v"

        /** The surface charge fades over hours, so more often would only fill the table. */
        private const val ADAPTER_EVERY_MS = 5 * 60_000L

        /** The first question goes out right after the adapter's reading. */
        private const val ON_ALREADY_MS = 3_000L
        private const val CHECK_MS = 120_000L
        const val TRIP_GAP_MS = 5 * 60_000L
        const val RESEND_AFTER_MS = 60 * 60_000L

        /** Under a minute, or a signal asked for once a minute would be stored every other time. */
        private const val REPEAT_AFTER_MS = 55_000L
        private const val DAY_MS = 24 * 60 * 60_000L
        private const val MAX_KM_A_DAY = 700

        private fun save(db: SQLiteDatabase, trip: TripSummary) = with(trip) {
            db.execSQL(
                "INSERT OR REPLACE INTO trips VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                arrayOf<Any?>(
                    id, startedAt, lastAt, startKm, endKm, maxKmh, movingMs, electricMs, socStart, socEnd,
                    fuelL, fuelKm, marks.joinToString(" ") { (km, liters) -> "$km:$liters" }.ifEmpty { null },
                    outsideC, coolantStartC, warmKm, regenKwh, drivenKm,
                ),
            )
        }

        /** `1:0.09 2:0.16` */
        private fun marks(text: String?): List<Pair<Int, Double>> = text?.split(' ').orEmpty().mapNotNull {
            val (km, liters) = it.split(':').takeIf { parts -> parts.size == 2 } ?: return@mapNotNull null
            (km.toIntOrNull() ?: return@mapNotNull null) to (liters.toDoubleOrNull() ?: return@mapNotNull null)
        }

        /** Version 5: the adapter's own voltmeter. A few rows a day, and they stay. */
        private const val FIFTH = """CREATE TABLE adapter_volts (
                ts INTEGER PRIMARY KEY,
                mv INTEGER NOT NULL,
                since_car INTEGER,
                car_mv INTEGER,
                sent INTEGER NOT NULL
            )"""

        /** Version 4: the fuel. Older trips never have any. */
        private val fourth = listOf("fuel_l", "fuel_km", "marks", "outside_c", "coolant_start_c", "warm_km", "regen_kwh", "driven_km")
            .map { "ALTER TABLE trips ADD COLUMN $it ${if (it == "marks") "TEXT" else "REAL"}" } +
            "CREATE TABLE fuel_by_km (km INTEGER PRIMARY KEY, liters REAL NOT NULL, counted_km REAL NOT NULL)"

        /** Version 2: trips and candidates. */
        private val second = listOf(
            """CREATE TABLE trips (
                id TEXT PRIMARY KEY,
                started_at INTEGER NOT NULL,
                last_at INTEGER NOT NULL,
                start_km REAL, end_km REAL, max_kmh REAL,
                moving_ms INTEGER NOT NULL, electric_ms INTEGER NOT NULL,
                soc_start REAL, soc_end REAL
            )""",
            "CREATE INDEX trips_newest ON trips (started_at)",
            """CREATE TABLE candidates (
                request TEXT PRIMARY KEY,
                answered_still INTEGER NOT NULL, answered_moving INTEGER NOT NULL,
                refused INTEGER NOT NULL,
                silent INTEGER NOT NULL, silent_days INTEGER NOT NULL,
                odd INTEGER NOT NULL,
                disturbed INTEGER NOT NULL, disturbed_days INTEGER NOT NULL,
                last_silent_day INTEGER, last_disturbed_day INTEGER,
                last_at INTEGER NOT NULL,
                last_raw TEXT NOT NULL
            )""",
        )

        /**
         * Trips from the samples that are still here. Uploads delete the oldest first, so the oldest trip may have lost its
         * beginning. The running one knows its real start.
         */
        private fun tripsFromSamples(db: SQLiteDatabase) {
            val meters = LinkedHashMap<String, TripMeter>()
            db.rawQuery("SELECT trip, trip_started_at, trip_start_km, last_answer FROM state WHERE trip IS NOT NULL", null).use {
                if (it.moveToFirst()) {
                    val trip = TripSummary(it.getString(0), it.getLong(1), it.getLong(3), it.doubleOrNull(2), it.doubleOrNull(2))
                    meters[trip.id] = TripMeter(trip, TripMeter.STORED_GAP_MS)
                }
            }
            db.rawQuery("SELECT ts, trip, key, num, text FROM samples ORDER BY seq", null).use { row ->
                while (row.moveToNext()) {
                    val ts = row.getLong(0)
                    val id = row.getString(1)
                    val meter = meters.getOrPut(id) { TripMeter(TripSummary(id, ts, ts), TripMeter.STORED_GAP_MS) }
                    if (ts > meter.summary.lastAt) meter.answered(ts)
                    meter.read(ts, Reading(row.getString(2), row.doubleOrNull(3), if (row.isNull(4)) null else row.getString(4)))
                }
            }
            for (meter in meters.values) save(db, meter.summary)
        }

        /** Version 3: what the screens show without the car. */
        private val third = listOf(
            "CREATE TABLE last_values (key TEXT PRIMARY KEY, ts INTEGER NOT NULL, num REAL, text TEXT)",
            """CREATE TABLE parking (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                parked_at INTEGER,
                still INTEGER NOT NULL,
                lat REAL, lon REAL, radius_m REAL
            )""",
        )

        /** From the samples that are still here. The last drive that moved ended where the car is now, though nobody noted the spot. */
        private fun lastFromSamples(db: SQLiteDatabase) {
            // With MAX, SQLite takes the other columns from the same row.
            db.execSQL(
                """INSERT INTO last_values SELECT key, MAX(ts), num, text FROM samples
                    WHERE key IN (${LAST_VALUES.joinToString { "'$it'" }}) GROUP BY key""",
            )
            db.execSQL(
                """INSERT INTO parking (id, parked_at, still)
                    SELECT 1, last_at, 1 FROM trips WHERE moving_ms > 0 ORDER BY started_at DESC LIMIT 1""",
            )
        }

        private val schema = listOf(
            """CREATE TABLE samples (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                trip TEXT NOT NULL,
                key TEXT NOT NULL,
                num REAL,
                text TEXT,
                confirmed_at INTEGER,
                CHECK ((num IS NULL) <> (text IS NULL))
            )""",
            "CREATE INDEX samples_unconfirmed ON samples (seq) WHERE confirmed_at IS NULL",
            "CREATE INDEX samples_confirmed ON samples (confirmed_at) WHERE confirmed_at IS NOT NULL",
            """CREATE TABLE quarantine (
                seq INTEGER PRIMARY KEY, ts INTEGER, trip TEXT, key TEXT, num REAL, text TEXT, confirmed_at INTEGER,
                reason TEXT NOT NULL,
                refused_at INTEGER NOT NULL
            )""",
            "CREATE TABLE odometer (ts INTEGER PRIMARY KEY, km REAL NOT NULL)",
            """CREATE TABLE state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                device TEXT NOT NULL,
                trip TEXT,
                trip_started_at INTEGER,
                trip_start_km REAL,
                last_answer INTEGER NOT NULL DEFAULT 0,
                last_upload INTEGER
            )""",
        )

        fun open(file: File, baseline: Baseline? = null, log: (String) -> Unit): Store = try {
            openChecked(file, baseline, log)
        } catch (e: SQLiteDatabaseCorruptException) {
            val suffix = ".damaged-${System.currentTimeMillis()}"
            log("The database is damaged (${e.message}). It's kept as ${file.name}$suffix, and a new one starts")
            for (part in listOf("", "-wal", "-shm")) File(file.path + part).renameTo(File(file.path + suffix + part))
            openChecked(file, baseline, log)
        }

        private fun openChecked(file: File, baseline: Baseline?, log: (String) -> Unit): Store {
            file.parentFile?.mkdirs()
            val db = SQLiteDatabase.openDatabase(
                file,
                SQLiteDatabase.OpenParams.Builder()
                    .addOpenFlags(SQLiteDatabase.CREATE_IF_NECESSARY)
                    .setJournalMode(SQLiteDatabase.JOURNAL_MODE_WAL)
                    .setSynchronousMode(SQLiteDatabase.SYNC_MODE_FULL)
                    .setErrorHandler(DatabaseErrorHandler { log("SQLite reports a damaged database") })
                    .build(),
            )
            try {
                val health = db.rawQuery("PRAGMA quick_check(1)", null).use {
                    it.moveToFirst()
                    it.getString(0)
                }
                if (health != "ok") throw SQLiteDatabaseCorruptException(health)
                if (db.version < VERSION) {
                    db.beginTransaction()
                    try {
                        if (db.version < 1) {
                            schema.forEach(db::execSQL)
                            baseline?.let { db.execSQL("INSERT INTO odometer (ts, km) VALUES (${it.ts}, ${it.km})") }
                        }
                        if (db.version < 2) second.forEach(db::execSQL)
                        if (db.version < 4) fourth.forEach(db::execSQL) // Ahead of the next step, which saves trips the way they are now.
                        if (db.version < 2) tripsFromSamples(db)
                        if (db.version < 3) {
                            third.forEach(db::execSQL)
                            lastFromSamples(db)
                        }
                        db.execSQL(FIFTH)
                        db.version = VERSION
                        db.setTransactionSuccessful()
                    } finally {
                        db.endTransaction()
                    }
                }
                return Store(db, baseline, log)
            } catch (e: Exception) {
                db.close()
                throw e
            }
        }
    }
}
