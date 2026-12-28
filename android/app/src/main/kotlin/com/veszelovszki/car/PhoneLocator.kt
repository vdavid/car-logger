package com.veszelovszki.car

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import com.veszelovszki.car.core.Fix
import com.veszelovszki.car.core.Locator
import java.util.concurrent.Executors

/** What Android lets the app know about the phone's location, in the bridge's words. Only [ON] is enough for every drive. */
enum class LocationAccess(val word: String) {
    ON("on"),

    /** Only while the app is on the screen, and most drives end with it closed. */
    NOT_ALWAYS("not-always"),

    /** Within a kilometer or two, which finds no car. */
    NOT_PRECISE("not-precise"),
    NO_PERMISSION("no-permission"),

    /** The phone's own switch, for all apps. */
    OFF("off");

    companion object {
        fun of(context: Context): LocationAccess {
            fun has(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
            return when {
                !has(Manifest.permission.ACCESS_COARSE_LOCATION) -> NO_PERMISSION
                !has(Manifest.permission.ACCESS_FINE_LOCATION) -> NOT_PRECISE
                !has(Manifest.permission.ACCESS_BACKGROUND_LOCATION) -> NOT_ALWAYS
                !context.getSystemService(LocationManager::class.java).isLocationEnabled -> OFF
                else -> ON
            }
        }
    }
}

/**
 * The phone's location, for the short whiles [com.veszelovszki.car.core.Parking] wants it. It works offline.
 *
 * With "all the time" granted, [CarService] doesn't need the `location` type. Without it, Android refuses to start a service
 * of that type in the background, where it mostly starts. So the type could only do harm.
 * Any foreground service exempts the app from the few-times-an-hour limit.
 */
class PhoneLocator(private val context: Context) : Locator {
    private val manager = context.getSystemService(LocationManager::class.java)

    /** A thread of its own, since every fix may be written to the disk. */
    private val executor = Executors.newSingleThreadExecutor { Thread(it, "location").apply { isDaemon = true } }
    private var listener: LocationListener? = null

    @SuppressLint("MissingPermission")
    @Synchronized
    override fun listen(forMs: Long, onFix: (Fix) -> Unit) {
        stop()
        AppState.location = LocationAccess.of(context)
        if (AppState.location != LocationAccess.ON && AppState.location != LocationAccess.NOT_ALWAYS) return
        val request = LocationRequest.Builder(EVERY_MS).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).setDurationMillis(forMs).build()
        val fresh = LocationListener { place ->
            if (place.hasAccuracy()) onFix(Fix(place.latitude, place.longitude, place.accuracy.toDouble(), place.elapsedRealtimeMillis))
        }
        val provider = if (manager.hasProvider(LocationManager.FUSED_PROVIDER)) LocationManager.FUSED_PROVIDER else LocationManager.GPS_PROVIDER
        try {
            manager.requestLocationUpdates(provider, request, executor, fresh)
            listener = fresh
        } catch (e: RuntimeException) { // No such provider, or the permission just went away. It costs only the map.
            AppState.log("Can't look for the phone's location: ${e.javaClass.simpleName}")
        }
    }

    @Synchronized
    override fun stop() {
        listener?.let(manager::removeUpdates)
        listener = null
    }

    private companion object {
        const val EVERY_MS = 1_000L
    }
}
