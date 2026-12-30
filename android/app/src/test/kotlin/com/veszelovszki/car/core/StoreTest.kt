package com.veszelovszki.car.core

import android.database.SQLException
import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class StoreTest {
    @get:Rule val folder = TemporaryFolder()
    private val file by lazy { File(folder.root, "samples.db") }
    private val logged = mutableListOf<String>()
    private fun open(at: File = file, baseline: Baseline? = Baseline(1_798_474_800_000, 380_380)) = Store.open(at, baseline) { logged += it }

    private val start = 1_798_473_600_000L
    private val minute = 60_000L
    private val hour = 60 * minute
    private val day = 24 * hour
    private fun km(value: Int) = listOf(Reading("odometer_km", num = value.toDouble()))
    private fun rpm(value: Int) = listOf(Reading("rpm", num = value.toDouble()))
    private fun Store.values(key: String) = unconfirmed(100_000).filter { it.key == key }.map { it.num!!.toInt() }

    @Test fun `every connection commits to the disk`() {
        open().close()
        val db = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY)
        db.rawQuery("PRAGMA journal_mode", null).use { it.moveToFirst(); assertEquals("wal", it.getString(0)) }
        db.close()
        // A pragma is per connection, so ask the store's own.
        val store = open()
        val own = Store::class.java.getDeclaredField("db").apply { isAccessible = true }.get(store) as SQLiteDatabase
        own.rawQuery("PRAGMA synchronous", null).use { it.moveToFirst(); assertEquals("FULL", 2, it.getInt(0)) }
    }

    @Test fun `seqs never repeat, even when the newest rows are gone and the process crashes`() {
        var store = open()
        repeat(5) { store.record(start + it, rpm(it)) }
        assertEquals((1L..5).toList(), store.unconfirmed(10).map { it.seq })
        val all = store.unconfirmed(10)
        store.confirm(all, start)
        store.delete(all)
        assertEquals(0, store.unconfirmed(10).size)

        store = open(crashCopy(file, File(folder.root, "crash")))
        store.record(start + 10, rpm(10))
        assertEquals(listOf(6L), store.unconfirmed(10).map { it.seq })
    }

    @Test fun `stores changes, and repeats once a minute`() {
        val store = open()
        for (second in 0..180) store.record(start + second * 1_000, rpm(if (second < 10) 1 else 2))
        assertEquals(listOf(1, 2, 2, 2, 2), store.values("rpm"))
        assertEquals(5, store.pending)
    }

    @Test fun `a signal asked once a minute is stored every time`() {
        val store = open()
        for (i in 0..4) store.record(start + i * 59_990, rpm(7))
        assertEquals(5, store.values("rpm").size)
    }

    @Test fun `a trip ends after five silent minutes, across restarts too`() {
        var store = open()
        store.record(start, rpm(1))
        val first = store.trip!!
        store.answered(start + 4 * minute)
        store.record(start + 8 * minute, rpm(2))
        assertEquals(first.id, store.trip!!.id)
        store.close()

        store = open()
        assertEquals(first, store.trip)
        store.record(start + 12 * minute, rpm(3))
        assertEquals(first.id, store.trip!!.id)
        store.record(start + 18 * minute, rpm(3) + km(380_400))
        assertNotEquals(first.id, store.trip!!.id)
        assertEquals(380_400.0, store.trip!!.startKm!!, 0.0)
        assertEquals(listOf(first.id, store.trip!!.id), store.unconfirmed(100).map { it.trip }.distinct())
    }

    @Test fun `an odometer never goes down or jumps, across restarts too`() {
        var store = open()
        assertEquals(km(380_400), store.record(start, km(380_400)))
        assertEquals(km(381_000), store.record(start + hour, km(381_000)))
        assertEquals(emptyList<Reading>(), store.record(start + 2 * hour, km(380_999)))
        assertEquals("700 a day in total", emptyList<Reading>(), store.record(start + 3 * hour, km(381_101)))
        store.close()

        store = open()
        assertEquals(emptyList<Reading>(), store.record(start + 4 * hour, km(125_089)))
        assertEquals(emptyList<Reading>(), store.record(start + 4 * hour, km(999_999)))
        assertEquals(km(381_101), store.record(start + 26 * hour, km(381_101)))
        assertEquals("two weeks away", km(388_000), store.record(start + 15 * day, km(388_000)))
        assertEquals(emptyList<Reading>(), store.record(start + 16 * day, km(388_701 + 700)))
        assertEquals(listOf(380_400, 381_000, 381_101, 388_000), store.values("odometer_km"))
        assertEquals(listOf(380_999, 381_101, 125_089, 999_999, 389_401), store.values("odometer_km_rejected"))
    }

    @Test fun `even the first odometer is checked, against a known reading of this car`() {
        val store = open()
        assertEquals(emptyList<Reading>(), store.record(start, km(900_000)))
        assertEquals("the baseline isn't a sample", emptyList<Int>(), store.values("odometer_km"))
        assertEquals(listOf(900_000), store.values("odometer_km_rejected"))
        assertNull(store.trip!!.startKm)
        assertEquals(km(380_400), store.record(start + day, km(380_400)))
        assertEquals(listOf(380_400), store.values("odometer_km"))
        assertEquals(380_400.0, store.trip!!.startKm!!, 0.0)
    }

    @Test fun `without a known reading, the first odometer passes and the next ones get checked`() {
        val store = open(baseline = null)
        assertEquals(km(52_000), store.record(start, km(52_000)))
        assertEquals(emptyList<Reading>(), store.record(start + hour, km(53_000)))
        assertEquals(start to 52_000.0, store.lastOdometer())
    }

    @Test fun `the last odometer survives a restart, and the baseline isn't one`() {
        var store = open()
        assertNull(store.lastOdometer())
        store.record(start + hour, km(380_400))
        store.record(start + 2 * hour, km(380_410))
        store.record(start + 3 * hour, km(900_000))
        store.close()
        store = open()
        assertEquals(start + 2 * hour to 380_410.0, store.lastOdometer())
        store.record(start + 40 * day, km(380_500))
        assertEquals(start + 40 * day to 380_500.0, store.lastOdometer())
    }

    @Test fun `a clock set back can't loosen the odometer rule or stop the storing`() {
        val store = open()
        store.record(start, km(380_500))
        store.record(start - 30 * day, km(380_499))
        store.record(start - 30 * day, km(381_300))
        assertEquals(km(380_505), store.record(start - 29 * day, km(380_505)))
    }

    @Test fun `a failed write is retried with the next reading`() {
        val store = open()
        store.record(start, rpm(1))
        val bad = listOf(Reading("rpm", num = 2.0), Reading("broken", num = 1.0, text = "both"))
        assertThrows(SQLException::class.java) { store.record(start + 1, bad) }
        assertEquals("all or nothing", listOf(1), store.values("rpm"))
        store.record(start + 2, rpm(2))
        assertEquals(listOf(1, 2), store.values("rpm"))
        assertEquals(2, store.pending)
    }

    @Test fun `a damaged database is set aside, and a new one has a new name`() {
        val old = open()
        val device = old.device
        repeat(200) { old.record(start + it, rpm(it)) }
        old.close()
        file.writeBytes(file.readBytes().also { bytes -> for (i in 100 until bytes.size) bytes[i] = 0x5A })
        val fresh = open()
        assertNotEquals(device, fresh.device)
        fresh.record(start, rpm(1))
        assertTrue(folder.root.list()!!.any { it.startsWith("samples.db.damaged-") })
        assertTrue(logged.toString(), logged.any { "damaged" in it })
    }

    private fun drive(store: Store, from: Long, seconds: Int, kmh: (Int) -> Int, turns: (Int) -> Int) {
        for (s in 0..seconds) {
            store.record(from + s * 1_000, rpm(turns(s)))
            store.record(from + s * 1_000 + 300, listOf(Reading("speed_kmh", num = kmh(s).toDouble())))
        }
    }
    private fun soc(value: Int) = listOf(Reading("hv_soc_pct", num = value.toDouble()))

    @Test fun `a trip's summary counts moving and electric time, also through a crash`() {
        var store = open()
        store.record(start, km(380_400) + soc(60))
        // A minute at a steady 40 on the battery, a minute at 80 with the engine, a minute standing.
        val kmh = { s: Int -> if (s < 60) 40 else if (s < 120) 80 else 0 }
        val turns = { s: Int -> if (s < 60) 0 else 1_500 }
        drive(store, start, 55, kmh, turns)
        store = open(crashCopy(file, File(folder.root, "crash")))
        val afterCrash = store.trips().single()
        assertTrue("${afterCrash.movingMs}", afterCrash.movingMs in 43_000..55_000)
        drive(store, start + 56_000, 130, { kmh(it + 56) }, { turns(it + 56) })
        store.record(start + 187_000, km(380_402) + km(125_000) + soc(55))
        val trip = store.trips().single()
        assertTrue("${trip.movingMs}", trip.movingMs in 108_000..120_000)
        assertTrue("${trip.electricMs}", trip.electricMs in 48_000..60_000)
        assertEquals(listOf(380_400.0, 380_402.0, 80.0, 60.0, 55.0), listOf(trip.startKm, trip.endKm, trip.maxKmh, trip.socStart, trip.socEnd))
        assertTrue(store.isRunning(trip, start + 190_000))
        assertTrue("endedAt" !in trip.fields(isRunning = true) && "fuelL" !in trip.fields(isRunning = true))
        assertTrue(!store.isRunning(trip, start + 187_000 + 5 * minute + 1))
        assertEquals(start + 187_000, trip.fields(isRunning = false)["endedAt"])
    }

    @Test fun `trips stay when their samples are gone, newest first`() {
        var store = open()
        repeat(3) { store.record(start + it * hour, rpm(it)) }
        val all = store.unconfirmed(10)
        store.confirm(all, start)
        store.delete(all)
        val ids = store.trips().map { it.id }
        assertEquals(listOf(2, 1, 0).map { start + it * hour }, store.trips().map { it.startedAt })
        store.close()
        store = open()
        assertEquals(ids, store.trips().map { it.id })
        repeat(210) { store.record(start + (it + 3) * hour, rpm(it)) }
        assertEquals(200, store.trips().size)
        assertEquals(start + 212 * hour, store.trips().first().startedAt)
    }

    @Test fun `an older database gets the trips that are still in it, and nothing else changes`() {
        var store = open()
        store.record(start, km(380_400) + soc(60))
        drive(store, start, 180, { if (it < 120) 50 else 0 }, { if (it < 60) 0 else 1_200 })
        store.record(start + 180_500, km(380_402))
        store.record(start + hour, km(380_402) + rpm(0))
        val samples = store.unconfirmed(10_000)
        val live = store.trips()
        val device = store.device
        store.close()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use {
            it.execSQL("DROP TABLE trips")
            it.execSQL("DROP TABLE candidates")
            it.execSQL("DROP TABLE last_values")
            it.execSQL("DROP TABLE parking")
            it.execSQL("DROP TABLE fuel_by_km")
            it.execSQL("DROP TABLE adapter_volts")
            it.version = 1
        }

        store = open()
        assertEquals(device, store.device)
        assertEquals(samples, store.unconfirmed(10_000))
        val built = store.trips()
        assertEquals(live.map { it.id }, built.map { it.id })
        assertEquals(live[0], built[0])
        assertTrue("${built[1]}", built[1].movingMs in 115_000..121_000 && built[1].electricMs in 55_000..61_000)
        // Stored samples have too many holes to count fuel.
        assertEquals(live[1].copy(movingMs = 0, electricMs = 0, lastAt = 0, drivenKm = null), built[1].copy(movingMs = 0, electricMs = 0, lastAt = 0))
        assertEquals(live[0].id, store.trip!!.id)
    }

    /** Version 2 as it shipped in 0.5.0, with what a phone has in it. */
    private fun versionTwo() = SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
        for (sql in listOf(
            """CREATE TABLE samples (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, trip TEXT NOT NULL, key TEXT NOT NULL,
                num REAL, text TEXT, confirmed_at INTEGER, CHECK ((num IS NULL) <> (text IS NULL)))""",
            "CREATE INDEX samples_unconfirmed ON samples (seq) WHERE confirmed_at IS NULL",
            "CREATE INDEX samples_confirmed ON samples (confirmed_at) WHERE confirmed_at IS NOT NULL",
            """CREATE TABLE quarantine (seq INTEGER PRIMARY KEY, ts INTEGER, trip TEXT, key TEXT, num REAL, text TEXT, confirmed_at INTEGER,
                reason TEXT NOT NULL, refused_at INTEGER NOT NULL)""",
            "CREATE TABLE odometer (ts INTEGER PRIMARY KEY, km REAL NOT NULL)",
            """CREATE TABLE state (id INTEGER PRIMARY KEY CHECK (id = 1), device TEXT NOT NULL, trip TEXT, trip_started_at INTEGER,
                trip_start_km REAL, last_answer INTEGER NOT NULL DEFAULT 0, last_upload INTEGER)""",
            """CREATE TABLE trips (id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, last_at INTEGER NOT NULL, start_km REAL, end_km REAL,
                max_kmh REAL, moving_ms INTEGER NOT NULL, electric_ms INTEGER NOT NULL, soc_start REAL, soc_end REAL)""",
            "CREATE INDEX trips_newest ON trips (started_at)",
            """CREATE TABLE candidates (request TEXT PRIMARY KEY, answered_still INTEGER NOT NULL, answered_moving INTEGER NOT NULL,
                refused INTEGER NOT NULL, silent INTEGER NOT NULL, silent_days INTEGER NOT NULL, odd INTEGER NOT NULL,
                disturbed INTEGER NOT NULL, disturbed_days INTEGER NOT NULL, last_silent_day INTEGER, last_disturbed_day INTEGER,
                last_at INTEGER NOT NULL, last_raw TEXT NOT NULL)""",
            "INSERT INTO state VALUES (1, 'a-phone', 'b', ${start + hour}, 380402, ${start + hour + 5}, $start)",
            "INSERT INTO odometer VALUES ($start, 380402)",
            // The car was only switched on in the newest one.
            "INSERT INTO trips VALUES ('a', $start, ${start + 9 * minute}, 380400, 380402, 50, 400000, 300000, 60, 55)",
            "INSERT INTO trips VALUES ('b', ${start + hour}, ${start + hour + 5}, 380402, 380402, 0, 0, 0, 55, 55)",
            "INSERT INTO samples VALUES (7, $start, 'a', 'hv_soc_pct', 60, NULL, NULL)",
            "INSERT INTO samples VALUES (8, ${start + minute}, 'a', 'hv_soc_pct', 55, NULL, $start)",
            "INSERT INTO samples VALUES (9, ${start + minute}, 'a', 'fault_codes', NULL, '', NULL)",
            "INSERT INTO samples VALUES (10, ${start + minute}, 'a', 'rpm', 900, NULL, NULL)",
        )) db.execSQL(sql)
        db.version = 2
    }

    @Test fun `version 2 keeps everything, and what the screens show without the car comes from its samples`() {
        versionTwo()
        repeat(2) { // The second time, there's nothing left to migrate.
            val store = open()
            assertEquals("a-phone", store.device)
            assertEquals(listOf(7L, 9L, 10L), store.unconfirmed(10).map { it.seq })
            assertEquals(1, store.confirmedOnce(10, start + 2 * hour).size)
            assertEquals(listOf("b", "a"), store.trips().map { it.id })
            assertEquals(400_000, store.trips()[1].movingMs)
            assertEquals(380_402.0, store.lastOdometer()!!.second, 0.0)
            assertEquals(
                setOf(start + minute to Reading("hv_soc_pct", num = 55.0), start + minute to Reading("fault_codes", text = "")),
                store.lastValues().toSet(),
            )
            assertEquals("the last drive that moved", ParkingRecord(start + 9 * minute, isStill = true), store.parking())
            store.close()
        }
        val store = open()
        store.record(start + 2 * hour, rpm(1))
        assertEquals(11L, store.unconfirmed(10).last().seq)
    }

    /** Version 3 as it shipped in 0.9.0. */
    @Test fun `version 3 keeps its trips, its last values, and its parking, and none of them gets fuel`() {
        versionTwo()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
            db.execSQL("CREATE TABLE last_values (key TEXT PRIMARY KEY, ts INTEGER NOT NULL, num REAL, text TEXT)")
            db.execSQL("CREATE TABLE parking (id INTEGER PRIMARY KEY CHECK (id = 1), parked_at INTEGER, still INTEGER NOT NULL, lat REAL, lon REAL, radius_m REAL)")
            db.execSQL("INSERT INTO last_values VALUES ('hv_soc_pct', 5, 44, NULL)")
            db.execSQL("INSERT INTO parking VALUES (1, 7, 1, 51.5, -0.1, 12)")
            db.version = 3
        }
        repeat(2) {
            val store = open()
            assertEquals(listOf("b", "a"), store.trips().map { it.id })
            assertTrue(store.trips().all { it.fuelL == null && it.marks.isEmpty() })
            assertEquals(listOf(5L to Reading("hv_soc_pct", num = 44.0)), store.lastValues())
            assertEquals(7L, store.parking().parkedAt)
            assertEquals(listOf(7L, 9L, 10L), store.unconfirmed(10).map { it.seq })
            assertNull(store.fuel(emptyList(), isLive = true))
            store.close()
        }
    }

    /** Version 4 as it shipped in 0.10.0 to 0.12.0. */
    @Test fun `version 4 keeps every trip with its fuel, and gets room for the adapter's voltmeter`() {
        versionTwo()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
            db.execSQL("CREATE TABLE last_values (key TEXT PRIMARY KEY, ts INTEGER NOT NULL, num REAL, text TEXT)")
            db.execSQL("CREATE TABLE parking (id INTEGER PRIMARY KEY CHECK (id = 1), parked_at INTEGER, still INTEGER NOT NULL, lat REAL, lon REAL, radius_m REAL)")
            for (column in listOf("fuel_l REAL", "fuel_km REAL", "marks TEXT", "outside_c REAL", "coolant_start_c REAL", "warm_km REAL", "regen_kwh REAL", "driven_km REAL")) {
                db.execSQL("ALTER TABLE trips ADD COLUMN $column")
            }
            db.execSQL("CREATE TABLE fuel_by_km (km INTEGER PRIMARY KEY, liters REAL NOT NULL, counted_km REAL NOT NULL)")
            db.execSQL("DELETE FROM trips")
            db.execSQL("INSERT INTO trips VALUES ('kept', $start, ${start + hour}, 380400, 380412, 80, 3000000, 1000000, 50, 55, 0.6, 12, '1:0.09 2:0.16', 4, 20, 3, 0.2, 12.5)")
            db.version = 4
        }
        repeat(2) {
            val store = open()
            val trip = store.trips().single { it.id == "kept" }
            assertEquals(0.6, trip.fuelL!!, 0.0)
            assertEquals(listOf(1 to 0.09, 2 to 0.16), trip.marks)
            assertEquals(12.5, trip.drivenKm!!, 0.0)
            assertEquals(listOf(7L, 9L, 10L), store.unconfirmed(10).map { it.seq })
            assertEquals(emptyList<AdapterReading>(), store.adapterReadings())
            store.close()
        }
    }

    private fun volts(value: Double) = listOf(Reading("system_12v", num = value), Reading("battery_12v", num = value - 1))
    private fun Store.adapterSamples() = unconfirmed(100_000).filter { it.key == "adapter_v" }.map { it.text }

    @Test fun `the adapter's voltmeter starts no trip, and becomes a sample with the car's next answer`() {
        var store = open()
        store.adapterVolts(start, 12.6, isFirst = true)
        assertNull(store.trip)
        assertEquals(0, store.pending)
        store.record(start + hour, rpm(1))
        assertEquals(listOf("$start 12600 - -"), store.adapterSamples())
        assertEquals(2, store.pending)
        assertEquals("the trip began with the car", start + hour, store.trip!!.startedAt)

        store.adapterVolts(start + 2 * hour, 13.1, isFirst = false)
        store.adapterVolts(start + 2 * hour + 4 * minute, 12.9, isFirst = false)
        store.adapterVolts(start + 2 * hour + 5 * minute, 12.8, isFirst = false)
        assertEquals("no trip gets longer", start + hour, store.trips().first().lastAt)
        store.close()
        store = open()
        assertEquals(listOf(13_100L to hour, 12_800L to hour + 5 * minute), store.adapterReadings().drop(1).map { it.mv to it.sinceCarMs })
        store.record(start + 3 * hour, rpm(2))
        store.record(start + 3 * hour + 1, rpm(3))
        assertEquals("each once", 3, store.adapterSamples().size)
        assertEquals(store.unconfirmed(100).size.toLong(), store.pending)
    }

    @Test fun `the car's own voltage checks the adapter only if the car was on before`() {
        val store = open()
        fun session(at: Long, adapter: Double, answersAfter: Long, car: Double, carAfter: Long): Long? {
            store.adapterVolts(at, adapter, isFirst = true)
            store.answered(at + answersAfter)
            store.record(at + carAfter - 1, rpm(at.toInt()))
            store.record(at + carAfter, volts(car))
            return store.adapterReadings().last().carMv
        }
        assertEquals(14_600L, session(start, 14.8, 300, 14.6, 20_000))
        assertEquals("$start 14800 0 14600", store.adapterSamples().single())
        assertNull("the car was switched on later", session(start + hour, 14.8, 5_000, 14.6, 20_000))
        assertNull("too long after", session(start + 2 * hour, 14.8, 300, 14.6, 130_000))
        assertEquals("the V-LINK reads a volt low", 14_600L, session(start + 5 * hour, 13.6, 300, 14.6, 20_000))
        assertNull("it began to charge in between", session(start + 6 * hour, 12.4, 300, 14.6, 20_000))
        store.record(start + 7 * hour, rpm(7))
        assertEquals(5, store.adapterSamples().size)
    }

    @Test fun `the voltmeter's reading on a drive is kept, and says nothing about the car`() {
        val store = open()
        val volts = listOf(Reading("battery_12v", num = 13.6))
        store.measured(start, volts)
        assertEquals("no trip, nothing to keep it in", 0, store.pending)
        store.record(start, rpm(1))
        store.measured(start + 60_000, volts)
        assertEquals(listOf(13.6), store.unconfirmed(10).filter { it.key == "battery_12v" }.map { it.num })
        assertEquals(store.unconfirmed(10).size.toLong(), store.pending)
        assertEquals(start, store.lastAnswerAt)
        assertEquals(start, store.trips().single().lastAt)
        store.measured(start + hour, volts)
        assertEquals("the car was gone by then", 2, store.unconfirmed(10).size)
        store.close()
        assertEquals(start, open().lastAnswerAt)
    }

    @Test fun `a value that a raw answer has already is shown and not stored`() {
        val store = open()
        val readings = listOf(Reading("raw_7e2_2181", text = "50", isRaw = true), Reading("hv_block_1_v", num = 25.0, isStored = false))
        assertEquals(readings, store.record(start, readings))
        assertEquals(listOf("raw_7e2_2181"), store.unconfirmed(10).map { it.key })
    }

    /** At 60 km/h with the engine, from [from] for so many seconds. The air flow comes every ten. */
    private fun burn(store: Store, from: Long, seconds: Int) = repeat(seconds) {
        val ts = from + it * 1_000
        store.record(ts, rpm(1_700) + if (it % 10 == 0) listOf(Reading("maf_g_s", num = 9.0)) else emptyList())
        store.record(ts + 400, listOf(Reading("speed_kmh", num = 60.0)))
    }

    @Test fun `a short trip that lost its engine isn't counted, and says how far it really went`() {
        val store = open()
        store.airFlow(isAsked = true)
        store.record(start, km(380_400))
        // 1.8 km on the battery, then 1.2 km with an engine that nobody could ask.
        drive(store, start + 1_000, 108, { 60 }, { 0 })
        store.airFlow(isAsked = false)
        drive(store, start + 110_000, 72, { 60 }, { 1_700 })
        val trip = store.trips().single()
        assertEquals(1.8, trip.fuelKm!!, 0.1)
        assertEquals(3.0, trip.drivenKm!!, 0.1)
        assertNull(store.fuel(emptyList(), isLive = true)?.get("trip"))
        store.close()
        assertEquals(3.0, open().trips().single().drivenKm!!, 0.1)
    }

    @Test fun `the fuel survives a crash, once, for the trip and for the tank`() {
        val refuels = listOf(Refuel("2026-12-20", 380_390, 30.0))
        var store = open()
        store.airFlow(isAsked = true)
        store.record(start, km(380_400) + listOf(Reading("coolant_c", num = 8.0)))
        burn(store, start + 1_000, 300)
        store = open(crashCopy(file, File(folder.root, "crash")))
        store.airFlow(isAsked = true)
        val afterCrash = store.trips().single()
        assertEquals("ten seconds at most are gone", 5.0, afterCrash.fuelKm!!, 0.2)
        assertEquals(listOf(1, 2, 3), afterCrash.marks.map { it.first }.take(3))
        assertEquals(8.0, afterCrash.coolantStartC!!, 0.0)
        val fuel = store.fuel(refuels, isLive = false)!!
        assertEquals(setOf("checked", "tank"), fuel.keys)

        burn(store, start + 301_000, 300)
        store.record(start + 602_000, km(380_410))
        val trip = store.fuel(refuels, isLive = true)!!.getValue("trip") as Map<*, *>
        val tank = store.fuel(refuels, isLive = true)!!.getValue("tank") as Map<*, *>
        assertEquals(10.0, trip["km"] as Double, 0.3)
        assertEquals(listOf("2026-12-20", 20), listOf(tank["on"], tank["km"]))
        assertEquals("the trip is all that was counted", trip["liters"] as Double, tank["liters"] as Double, 1e-6)
        assertEquals(trip["km"] as Double, tank["countedKm"] as Double, 1e-6)
        store.close()
        assertEquals("nothing twice", tank["liters"] as Double, (open(File(File(folder.root, "crash"), file.name)).fuel(refuels, false)!!["tank"] as Map<*, *>)["liters"] as Double, 1e-6)
    }

    @Test fun `the last values outlive their samples and a crash`() {
        var store = open()
        store.record(start, soc(60) + rpm(900) + Reading("fault_codes", text = "P0A80"))
        store.record(start + minute, soc(55))
        val all = store.unconfirmed(10)
        store.confirm(all, start)
        store.delete(all)
        store = open(crashCopy(file, File(folder.root, "crash")))
        assertEquals(
            setOf(start + minute to Reading("hv_soc_pct", num = 55.0), start to Reading("fault_codes", text = "P0A80")),
            store.lastValues().toSet(),
        )
    }

    @Test fun `the parking spot survives a crash, and is in nothing that gets uploaded`() {
        var store = open()
        assertEquals(ParkingRecord(), store.parking())
        store.record(start, rpm(1))
        val parked = ParkingRecord(start, isStill = true, Spot(51.508, -0.1281, 12.5))
        store.save(ParkingRecord(null, isStill = false))
        store.save(parked)
        store = open(crashCopy(file, File(folder.root, "crash")))
        assertEquals(parked, store.parking())
        assertEquals(listOf("rpm"), store.unconfirmed(10).map { it.key })
    }

    @Test fun `what came of the candidates survives a restart`() {
        val store = open()
        val request = realCatalog.requests.first { it.isCandidate }
        val candidates = Candidates(store.trials(), save = store::save)
        for (outcome in Outcome.entries) candidates.record(request, outcome, moving = true, "7F2112", start)
        store.close()
        assertEquals(candidates.of(request), Candidates(open().trials()).of(request))
    }

    @Test fun `a second send waits an hour, and a clock set back doesn't make it wait forever`() {
        val store = open()
        store.record(start, rpm(1))
        val sample = store.unconfirmed(10)
        store.delete(sample)
        assertEquals("never without a first confirmation", 1, store.unconfirmed(10).size)
        store.confirm(sample, start)
        assertEquals(0, store.pending)
        assertEquals(0, store.confirmedOnce(10, start + hour - 1).size)
        assertEquals(sample, store.confirmedOnce(10, start + hour))
        assertEquals(0, store.confirmedOnce(10, start - day).size)
        assertEquals(sample, store.confirmedOnce(10, start - day + hour))
        assertNull(store.trip?.startKm)
    }
}
