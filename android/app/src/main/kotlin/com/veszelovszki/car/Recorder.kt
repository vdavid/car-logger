package com.veszelovszki.car

import android.database.SQLException
import com.veszelovszki.car.core.Parking
import com.veszelovszki.car.core.PollerEvents
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Steady
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier

/** Takes the poller's readings to the store first, then to the parking and the screen. */
class Recorder(private val store: Store, private val parking: Parking, private val steady: Steady = Steady()) : PollerEvents {
    @Volatile var isLive = false
        private set

    /** Whether the car ever answered in this session. */
    @Volatile var wasLive = false
        private set

    override fun live(isLive: Boolean) {
        this.isLive = isLive
        if (isLive) {
            wasLive = true
            parking.live()
            AppState.setLink(Phase.LIVE)
        } else if (!wasLive) AppState.setLink(Phase.CONNECTING, "Found the adapter, asking the car.")
        // Otherwise [silent] comes right away and knows more.
    }

    override fun silent(isCarOn: Boolean?) {
        // A car that's on may well be moving, so that's like losing the adapter. It only counts right after the car was live.
        parking.gone(wasLost = isCarOn != false)
        when (isCarOn) {
            true -> AppState.setLink(Phase.CAR_SILENT)
            false -> AppState.setLink(Phase.ADAPTER_ONLY)
            null -> AppState.setLink(Phase.CONNECTING, "The adapter answers, asking the car.")
        }
    }

    /** The session is over. With [wasLost], the adapter went away by itself. */
    fun closed(wasLost: Boolean) {
        isLive = false
        AppState.discovery?.lost()
        parking.gone(wasLost)
    }

    override fun answered(ts: Long) = guarded { store.answered(ts) }

    override fun adapterVolts(ts: Long, volts: Double, isFirst: Boolean) = guarded { store.adapterVolts(ts, volts, isFirst) }

    override fun readings(ts: Long, tier: Tier, readings: List<Reading>) {
        var believed = readings.filter { it.key != Store.ODOMETER }
        val shown = steady.of(ts, readings)
        guarded { believed = store.record(ts, readings, shown) }
        for (reading in believed) when (reading.key) {
            "speed_kmh" -> reading.num?.let(parking::speed)
            Store.ODOMETER -> reading.num?.let(parking::odometer)
        }
        val keys = believed.mapTo(HashSet()) { it.key }
        AppState.show(ts, tier, shown.filter { it.key in keys })
    }

    override fun measured(ts: Long, tier: Tier, readings: List<Reading>) {
        guarded { store.measured(ts, readings) }
        AppState.show(ts, tier, readings)
    }

    override fun airFlow(isAsked: Boolean) = store.airFlow(isAsked)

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
