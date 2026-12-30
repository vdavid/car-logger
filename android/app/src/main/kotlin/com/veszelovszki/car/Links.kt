package com.veszelovszki.car

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import java.net.URI
import java.net.URISyntaxException

/**
 * What the page may open in the browser. **It can't make up an address**, so nothing about the car can leave in one. An address
 * has to be, letter by letter:
 * - on the Acknowledgements page, among the guides' sources, or OpenStreetMap's. Tests in `ui/` compare the first two lists.
 * - or a whole https link in the owner's own notes in the CRM's copy (`how_to`). This looks it up in the copy, and doesn't take
 *   the page's word for it. What the owner wrote down as a link is theirs to open, wherever it leads.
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

    private val sources = setOf(
        "https://assets.sia.toyota.com/publications/en/omms-s/T-MMS-17PriusV/pdf/T-MMS-17PriusV.pdf",
        "https://media.toyota.co.uk/wp-content/uploads/sites/5/2021/03/1599224534200312MPriustechspecWLTP.pdf",
        // Toyota's publisher keeps the owner's manual there. Only this one file.
        "https://s3.amazonaws.com/cd-content.cd-1.prod.tweddle.com/d8e4d251-5171-43d1-82de-2b81fb332fcb/pdf/en_gb/3868db0f_53f7_4af2_946d_4615f6c2ff84.pdf",
        "https://www.bremboparts.com/europe/en/catalogue/toyota-prius-plus-w4-1-8-hybrid-zvw40w-zvw41w/000010538-1",
        "https://www.transportstyrelsen.se/sv/vagtrafik/fordon/fordonsregler/dack/",
        "https://www.transportstyrelsen.se/sv/vagtrafik/fordon/fordonsregler/dack/vinterdack/",
    )

    /** What ends a link in Markdown or plain text. */
    private val run = Regex("https://[^\\s<>\"`\\\\]+")
    private val afterLink = Regex("[)\\]].*|[.,;:!?*_'’”…]+")

    fun isAllowed(address: String, notes: List<String>) =
        address == MAP_CREDIT || address in acknowledged || address in sources || isIn(notes, address)

    private fun isIn(notes: List<String>, address: String): Boolean {
        val uri = try {
            URI(address)
        } catch (_: URISyntaxException) {
            return false
        }
        // `https://known.example@other.example` leads to the second one, so no link with a user in it.
        if (uri.scheme != "https" || uri.host.isNullOrEmpty() || uri.rawUserInfo != null) return false
        return notes.any { note ->
            run.findAll(note).any { (it.value.startsWith(address)) && it.value.drop(address.length).let { rest -> rest.isEmpty() || afterLink.matches(rest) } }
        }
    }

    fun open(context: Context, address: String) {
        if (!isAllowed(address, AppState.crm?.notes.orEmpty())) return AppState.log("The page asked for an address that it may not open")
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            AppState.log("No browser for a link") // It may be from the owner's notes, which go into no log.
        }
    }
}
