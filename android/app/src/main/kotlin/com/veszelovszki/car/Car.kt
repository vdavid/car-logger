package com.veszelovszki.car

import android.content.Context
import com.veszelovszki.car.core.Baseline
import com.veszelovszki.car.core.Candidates
import com.veszelovszki.car.core.CaptureLog
import com.veszelovszki.car.core.Catalog
import com.veszelovszki.car.core.PhoneClock
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.core.Uploader
import java.io.File

/** What lives as long as the process. Opening it touches the disk, so never call [get] on the main thread. */
class Car private constructor(context: Context) {
    val store = Store.open(File(context.filesDir, "samples.db"), baseline, AppState::log)
    val uploader = Uploader(store, BuildConfig.SERVER_URL, BuildConfig.UPLOAD_TOKEN, PhoneClock, AppState::log)
    val captures = CaptureLog(File(context.filesDir, "captures.jsonl"), AppState::log)
    val catalog = Catalog.parse(context.assets.open("signals.json").use { it.readBytes().decodeToString() })
    val candidates = Candidates(store.trials(), AppState::log, store::save)

    companion object {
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
            it.store.lastOdometer()?.let { (ts, km) -> AppState.recall(ts, Tier.once, Reading(Store.ODOMETER, num = km)) }
        }
    }
}
