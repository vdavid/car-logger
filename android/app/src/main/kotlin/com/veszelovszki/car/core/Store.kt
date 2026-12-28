package com.veszelovszki.car.core

import android.database.Cursor
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import com.veszelovszki.car.Json
import java.io.Closeable
import java.io.File
import java.util.UUID
import kotlin.math.abs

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

    private var lastAnswer = 0L

    private class Stored(val num: Double?, val text: String?, val ts: Long)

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
        pending = count("SELECT COUNT(*) FROM samples WHERE confirmed_at IS NULL")
        refused = count("SELECT COUNT(*) FROM quarantine")
    }

    /** The car answered, whatever it said. Starts a trip after five silent minutes. */
    @Synchronized
    fun answered(ts: Long) {
        val current = trip
        if (current == null || abs(ts - lastAnswer) > TRIP_GAP_MS) {
            val fresh = Trip(UUID.randomUUID().toString(), ts, null)
            transaction {
                write(
                    "UPDATE state SET trip = ?, trip_started_at = ?, trip_start_km = NULL, last_answer = ?",
                    fresh.id, ts, ts,
                )
            }
            trip = fresh
            lastStored.clear()
        }
        lastAnswer = ts
    }

    /**
     * Stores what changed, and what wasn't stored in the last minute. All or nothing. Returns the readings to believe:
     * an odometer that broke its rule is stored as `odometer_km_rejected` and left out.
     */
    @Synchronized
    fun record(ts: Long, readings: List<Reading>): List<Reading> {
        answered(ts)
        val current = trip!!
        val believed = readings.filter { it.key != ODOMETER || odometerFits(ts, it.num!!) }
        val due = readings
            .map { if (it in believed) it else it.copy(key = REJECTED_ODOMETER) }
            .filter { reading ->
                val last = lastStored[reading.key]
                last == null || last.num != reading.num || last.text != reading.text || abs(ts - last.ts) >= REPEAT_AFTER_MS
            }
        if (due.isEmpty()) return believed

        val km = due.firstOrNull { it.key == ODOMETER }?.num
        transaction {
            for (reading in due) {
                write(
                    "INSERT INTO samples (ts, trip, key, num, text) VALUES (?, ?, ?, ?, ?)",
                    ts, current.id, reading.key, reading.num, reading.text,
                )
            }
            write("UPDATE state SET last_answer = ?", ts)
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
        pending += due.size
        for (reading in due) lastStored[reading.key] = Stored(reading.num, reading.text, ts)
        if (km != null && current.startKm == null) trip = current.copy(startKm = km)
        return believed
    }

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

    private fun Cursor.doubleOrNull(column: Int) = if (isNull(column)) null else getDouble(column)

    companion object {
        const val ODOMETER = "odometer_km"
        const val REJECTED_ODOMETER = "odometer_km_rejected"
        const val TRIP_GAP_MS = 5 * 60_000L
        const val RESEND_AFTER_MS = 60 * 60_000L

        /** Under a minute, or a signal asked for once a minute would be stored every other time. */
        private const val REPEAT_AFTER_MS = 55_000L
        private const val DAY_MS = 24 * 60 * 60_000L
        private const val MAX_KM_A_DAY = 700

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
                if (db.version == 0) {
                    db.beginTransaction()
                    try {
                        schema.forEach(db::execSQL)
                        baseline?.let { db.execSQL("INSERT INTO odometer (ts, km) VALUES (${it.ts}, ${it.km})") }
                        db.version = 1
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
