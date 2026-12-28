package com.veszelovszki.car

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.SystemClock
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import kotlin.math.abs

/**
 * Android notices that the phone is in a vehicle, and the app goes looking for the adapter. Any vehicle will do: a wrong
 * guess costs five minutes of looking, and then [QUIET_MS] of ignoring vehicles, so a train ride can't do it again and again.
 */
object VehicleWatch {
    private const val QUIET_MS = 30 * 60_000L
    private const val SEARCHED_AT = "vehicle_search_at"

    fun isAllowed(context: Context) =
        context.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

    /**
     * Reboots, updates, and force stops lose the registration, so every start of the app repeats it. The same PendingIntent
     * replaces the earlier one.
     */
    @SuppressLint("MissingPermission")
    fun register(context: Context) {
        if (!isAllowed(context)) {
            AppState.autoStart = AutoStart.NO_PERMISSION
            return
        }
        val entering = ActivityTransition.Builder()
            .setActivityType(DetectedActivity.IN_VEHICLE)
            .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
            .build()
        // Mutable, since Play services put the event into it. Explicit, so nobody else can receive it.
        val callback = PendingIntent.getBroadcast(
            context, 0, Intent(context, VehicleReceiver::class.java),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        ActivityRecognition.getClient(context)
            .requestActivityTransitionUpdates(ActivityTransitionRequest(listOf(entering)), callback)
            .addOnSuccessListener {
                AppState.autoStart = AutoStart.ON
                AppState.log("Android will say when the phone is in a vehicle")
            }
            .addOnFailureListener {
                AppState.autoStart = AutoStart.OFF
                AppState.log("Can't watch for vehicles: $it")
            }
    }

    /** Starts the search, unless one runs or the last one found nothing a short while ago. */
    fun entered(context: Context, now: Long = System.currentTimeMillis()) {
        // Not even a longer search: only the car itself earns that.
        if (CarService.isRunning) return
        val searchedAt = prefs(context).getLong(SEARCHED_AT, 0)
        if (abs(now - searchedAt) < QUIET_MS) return AppState.log("In a vehicle, but the last search found nothing")
        if (CarService.start(context, "in a vehicle")) prefs(context).edit().putLong(SEARCHED_AT, now).apply()
    }

    /** The adapter answered, so the next ride deserves a search right away. */
    fun found(context: Context) = prefs(context).edit().remove(SEARCHED_AT).apply()

    private fun prefs(context: Context) = context.getSharedPreferences("app", Context.MODE_PRIVATE)
}

class VehicleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val events = ActivityTransitionResult.extractResult(intent)?.transitionEvents.orEmpty()
        val now = SystemClock.elapsedRealtimeNanos()
        val justEntered = events.any {
            it.activityType == DetectedActivity.IN_VEHICLE &&
                it.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER &&
                now - it.elapsedRealTimeNanos < FRESH_NS
        }
        if (justEntered) VehicleWatch.entered(context)
    }

    private companion object {
        /** Registering can deliver an event from long ago. */
        const val FRESH_NS = 5 * 60_000_000_000L
    }
}
