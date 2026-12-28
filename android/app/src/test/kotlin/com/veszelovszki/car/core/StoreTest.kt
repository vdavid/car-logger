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
            it.version = 1
        }

        store = open()
        assertEquals(device, store.device)
        assertEquals(samples, store.unconfirmed(10_000))
        val built = store.trips()
        assertEquals(live.map { it.id }, built.map { it.id })
        assertEquals(live[0], built[0])
        assertTrue("${built[1]}", built[1].movingMs in 115_000..121_000 && built[1].electricMs in 55_000..61_000)
        assertEquals(live[1].copy(movingMs = 0, electricMs = 0, lastAt = 0), built[1].copy(movingMs = 0, electricMs = 0, lastAt = 0))
        assertEquals(live[0].id, store.trip!!.id)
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
