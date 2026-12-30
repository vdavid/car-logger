package com.veszelovszki.car

import android.content.Context
import android.database.SQLException
import com.veszelovszki.car.core.AdapterVoltage
import com.veszelovszki.car.core.Baseline
import com.veszelovszki.car.core.Candidates
import com.veszelovszki.car.core.CaptureLog
import com.veszelovszki.car.core.Catalog
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.HistoryCopy
import com.veszelovszki.car.core.MapTiles
import com.veszelovszki.car.core.Parking
import com.veszelovszki.car.core.ParkingRecord
import com.veszelovszki.car.core.PhoneClock
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Splits
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.core.Tuner
import com.veszelovszki.car.core.Uploader
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException

/** What lives as long as the process. Opening it touches the disk, so never call [get] on the main thread. */
class Car private constructor(context: Context) {
    val store = Store.open(File(context.filesDir, "samples.db"), baseline, AppState::log)
    val uploader = Uploader(store, BuildConfig.SERVER_URL, BuildConfig.UPLOAD_TOKEN, PhoneClock, AppState::log)
    val history = HistoryCopy(File(context.filesDir, "history.json"), BuildConfig.SERVER_URL, BuildConfig.UPLOAD_TOKEN, store, PhoneClock, AppState::log)
    val captures = CaptureLog(File(context.filesDir, "captures.jsonl"), AppState::log)
    val catalog = Catalog.parse(
        context.assets.open("signals.json").use { it.readBytes().decodeToString() },
        private = try {
            context.assets.open("private-signals.json").use { it.readBytes().decodeToString() }
        } catch (_: FileNotFoundException) { // Most builds don't have it.
            null
        },
    )
    val candidates = Candidates(store.trials(), AppState::log, store::save, store::save)

    /** What works with the adapter that [met] saw last. */
    val tuner = File(context.filesDir, "adapter-tuning.json").let { Tuner(read(it), AppState::log, save = write(it)) }
    val splits = File(context.filesDir, "splits.json").let { Splits(catalog, read(it), AppState::log, save = write(it)) }
    internal val lastAdapter = context.getSharedPreferences("adapter", Context.MODE_PRIVATE)

    /** Whether that adapter's own voltmeter is safe to use. Kept at once: a crash in the middle of it is an answer too. */
    val voltage = lastAdapter.let { prefs ->
        AdapterVoltage(prefs.getString("voltage", null), AppState::log) { prefs.edit().putString("voltage", it).commit() }
    }

    private fun read(file: File) = try { file.readText() } catch (_: IOException) { null }
    private fun write(file: File): (String) -> Unit = {
        try { file.writeText(it) } catch (e: IOException) { AppState.log("Couldn't keep ${file.name}: ${e.message}") }
    }

    /**
     * Before the first question to an adapter. What the app learned about another one, or while it asked in another way, says nothing about this one, so that
     * starts over. Returns whether it did. The [address] stays in this phone, and out of the log.
     */
    fun met(address: String): Boolean {
        if (address.isEmpty()) return false
        if (lastAdapter.getString("address", null) == address && lastAdapter.getInt("asking", 0) == ASKING) return false
        // Last, so whatever goes wrong before it is tried again next time.
        if (!candidates.startOver()) return false
        tuner.startOver()
        voltage.startOver()
        lastAdapter.edit().putString("address", address).putInt("asking", ASKING).apply()
        AppState.log("Another adapter, or another way to ask: what stayed silent gets asked again")
        return true
    }

    val tiles = MapTiles(File(context.cacheDir, "tiles"), BuildConfig.VERSION_NAME, PhoneClock, AppState::log)
    val crm = CrmCopy(File(context.filesDir, "crm.json"), BuildConfig.CRM_URL, BuildConfig.CRM_CAR_TOKEN, PhoneClock, AppState::log)
    val maintenance = MaintenanceWatch(context, crm)
    val parking = Parking(
        PhoneClock, PhoneLocator(context), store.parking(), store.lastAnswerAt, store.lastOdometer()?.second, ::save, AppState::touch,
    )

    /** Blocks, see [CrmCopy.refresh]. */
    fun refreshCrm(olderThanMs: Long) {
        crm.refresh(olderThanMs, AppState::mayBeDriving)
        maintenance.update()
    }

    private fun save(parking: ParkingRecord) = try {
        store.save(parking)
    } catch (e: SQLException) { // A full disk. The screen still has it.
        AppState.log("Couldn't store the parking: ${e.javaClass.simpleName}")
    }

    private fun tierOf(key: String) = catalog.requests.find { request -> request.signals.any { it.key == key } }?.tier ?: Tier.once

    /** The last known values, for the screens without the car. Their tier decides how soon they stop counting as live. */
    fun recall() {
        for ((ts, reading) in store.lastValues()) AppState.recall(ts, tierOf(reading.key), reading)
        store.lastOdometer()?.let { (ts, km) -> AppState.recall(ts, Tier.once, Reading(Store.ODOMETER, num = km)) }
    }

    companion object {
        /** Goes up whenever the app asks in a way that may get an answer where there was silence. 1 is the first with the tester address behind 750. */
        private const val ASKING = 1

        private val baseline =
            if (BuildConfig.ODOMETER_BASELINE_KM > 0) Baseline(BuildConfig.ODOMETER_BASELINE_TS, BuildConfig.ODOMETER_BASELINE_KM) else null
        private var car: Car? = null

        /** One per process: two stores on one file would disagree about what's pending. */
        @Synchronized
        fun get(context: Context): Car = car ?: Car(context.applicationContext).also {
            car = it
            AppState.store = it.store
            AppState.uploader = it.uploader
            AppState.captures = it.captures
            AppState.catalog = it.catalog
            AppState.candidates = it.candidates
            AppState.tuner = it.tuner
            AppState.tiles = it.tiles
            AppState.parking = it.parking
            AppState.crm = it.crm
            AppState.maintenance = it.maintenance
            it.recall()
        }
    }
}
