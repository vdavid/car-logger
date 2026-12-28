package com.veszelovszki.car

import android.database.SQLException
import com.veszelovszki.car.core.PollerEvents
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier

/** Takes the poller's readings to the store first, then to the screen. */
class Recorder(private val store: Store) : PollerEvents {
    @Volatile var isLive = false
        private set

    /** Whether the car ever answered in this session. */
    @Volatile var wasLive = false
        private set

    override fun live(isLive: Boolean) {
        this.isLive = isLive
        if (isLive) wasLive = true
        AppState.setLink(
            if (isLive) Phase.LIVE else Phase.ADAPTER_ONLY,
            if (isLive) null else "The adapter answers, the car doesn't. Is it on?",
        )
    }

    override fun answered(ts: Long) = guarded { store.answered(ts) }

    override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
        var believed = readings.filter { it.key != Store.ODOMETER }
        guarded { believed = store.record(ts, readings) }
        AppState.show(ts, tier, believed)
    }

    override fun log(line: String) = AppState.log(line)

    /** A full disk must not stop the live view. */
    private fun guarded(write: () -> Unit) {
        try {
            write()
        } catch (e: SQLException) {
            AppState.log("Couldn't store a reading: ${e.message}")
        }
    }
}
