package com.veszelovszki.car

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.veszelovszki.car.core.Spot
import java.util.Locale

/** On foot to the car: in Google Maps, or else in any other map app, or else in the browser. */
object Directions {
    fun open(context: Context, spot: Spot) {
        val place = "%.6f,%.6f".format(Locale.ROOT, spot.lat, spot.lon)
        val walk = view("https://www.google.com/maps/dir/?api=1&destination=$place&travelmode=walking")
        val tries = listOf(Intent(walk).setPackage("com.google.android.apps.maps"), view("geo:$place?q=$place"), walk)
        for (intent in tries) {
            try {
                return context.startActivity(intent)
            } catch (_: ActivityNotFoundException) { // Its message has the place in it, so it stays out of the log.
                AppState.log("No app for ${intent.`package` ?: intent.scheme}, trying the next one")
            }
        }
    }

    private fun view(address: String) = Intent(Intent.ACTION_VIEW, Uri.parse(address))
}
