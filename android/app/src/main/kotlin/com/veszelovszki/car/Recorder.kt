package com.veszelovszki.car

import android.database.SQLException
import com.veszelovszki.car.core.Parking
import com.veszelovszki.car.core.PollerEvents
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier

/** Takes the poller's readings to the store first, then to the parking and the screen. */
class Recorder(private val store: Store, private val parking: Parking) : PollerEvents {
    @Volatile var isLive = false
        private set

    /** Whether the car ever answered in this session. */
    @Volatile var wasLive = false
        private set

    override fun live(isLive: Boolean) {
        this.isLive = isLive
        if (isLive) wasLive = true
        if (isLive) parking.live() else parking.gone(wasLost = false)
        AppState.setLink(if (isLive) Phase.LIVE else Phase.ADAPTER_ONLY)
    }

    /** The session is over. With [wasLost], the adapter went away by itself. */
    fun closed(wasLost: Boolean) {
        isLive = false
        parking.gone(wasLost)
    }

    override fun answered(ts: Long) = guarded { store.answered(ts) }

    override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
        var believed = readings.filter { it.key != Store.ODOMETER }
        guarded { believed = store.record(ts, readings) }
        for (reading in believed) when (reading.key) {
            "speed_kmh" -> reading.num?.let(parking::speed)
            Store.ODOMETER -> reading.num?.let(parking::odometer)
        }
        // The page has no use for a whole undecoded answer, and there are a hundred of them.
        AppState.show(ts, tier, believed.filterNot { it.isRaw })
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
