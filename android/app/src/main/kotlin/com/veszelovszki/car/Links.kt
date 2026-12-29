package com.veszelovszki.car

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * What the page may open in the browser: exactly the addresses on its Acknowledgements page, and OpenStreetMap's. The page can't
 * make up one of its own, so nothing about the car can leave in an address. A test in `ui/` compares this list with the page.
 */
object Links {
    const val MAP_CREDIT = "https://www.openstreetmap.org/copyright"

    private val acknowledged = setOf(
        "https://commons.wikimedia.org/wiki/File:Sweden_road_sign_C31-5.svg",
        "https://creativecommons.org/licenses/by-sa/4.0",
        "https://creativecommons.org/licenses/by/4.0",
        "https://developer.android.com/jetpack/androidx",
        "https://developer.android.com/studio/terms",
        "https://github.com/OBDb",
        "https://github.com/commaai/opendbc",
        "https://github.com/google/guava",
        "https://github.com/marcologous/hanken-grotesk",
        "https://github.com/zeux/meshoptimizer",
        "https://gltf-transform.dev",
        "https://gradle.org",
        "https://jspecify.dev",
        "https://kotlinlang.org",
        "https://openstreetmap.org/copyright",
        "https://pictogrammers.com/library/mdi",
        "https://priuschat.com/threads/geniii-prius-custom-pids-for-torque-app.98693",
        "https://scangauge.com/support/x-gauge-commands/prius",
        "https://sketchfab.com/3d-models/2012-toyota-prius-v-5fe40140c80a44c2a14a2c7d2028cc22",
        "https://svelte.dev",
        "https://tabler.io/icons",
        "https://testerpresent.com.au/DiagInfo/Adventures%20In%20Automotive%20Networks.pdf",
        "https://threejs.org",
        "https://vite.dev",
    )

    fun open(context: Context, address: String) {
        if (address != MAP_CREDIT && address !in acknowledged) return AppState.log("The page asked for an address that isn't on its list")
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)))
        } catch (_: ActivityNotFoundException) {
            AppState.log("No browser for $address")
        }
    }
}
