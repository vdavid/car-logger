package com.veszelovszki.car.core

import com.veszelovszki.car.Json

/** What each signal is, for the page's All readings: the bridge's `signalInfo`, and the one place that says where a signal lives. */
object SignalInfo {
    private const val ENGINE = "Engine"
    private const val HYBRID = "Hybrid system"
    private const val BATTERY = "Battery"
    private const val BRAKES = "Brakes and steering"
    private const val CLIMATE = "Climate"
    private const val BODY = "Body and lights"
    private const val DASHBOARD = "Dashboard"
    private const val TIRES = "Tires"
    private const val SIGNS = "Camera and radar"
    private const val OTHER = "Other"

    /** By the ECU that answers. */
    private val headers = mapOf(
        "7E0" to ENGINE, "7E2" to HYBRID, "7B0" to BRAKES, "7B3" to BRAKES, "7C4" to CLIMATE, "7C0" to DASHBOARD, "7D0" to DASHBOARD,
        "780" to BODY, "750/40" to BODY, "750/2A" to TIRES,
    )

    /** Answers about something else than the ECU that gives them. The hybrid ECU looks after the battery. */
    private val commands = mapOf(
        "7E0 2128" to DASHBOARD, "7E2 217D" to CLIMATE,
    ) + listOf("015B", "2181", "2187", "218A", "218E", "2192", "2195", "2198", "219B").associate { "7E2 $it" to BATTERY }

    /** Whoever tells them. */
    private val keys = mapOf("gear" to HYBRID)

    fun group(ask: Ask): String = when (ask) {
        is Ask.Query -> {
            val ecu = ask.header + (ask.subAddress?.let { "/$it" } ?: "")
            commands["$ecu ${ask.command}"] ?: headers[ecu] ?: OTHER
        }
        // The gear comes from the hybrid ECU. The rest of what we listen to is the body's.
        is Ask.Listen -> if (ask.canId == "127") HYBRID else BODY
    }

    fun json(catalog: Catalog): String {
        val known = catalog.requests.flatMap { request ->
            request.signals.map { signal ->
                signal.key to listOfNotNull(
                    "name" to signal.name,
                    signal.unit?.let { "unit" to it },
                    "group" to (keys[signal.key] ?: group(request.ask)),
                    "request" to "$request",
                    if (signal.raw) "raw" to true else null,
                ).toMap()
            }
        }
        val heard = Broadcasts.signals.flatMap { (id, signals) ->
            signals.map {
                it.key to listOfNotNull("name" to it.name, it.unit?.let { unit -> "unit" to unit }, "group" to SIGNS, "request" to "listen $id").toMap()
            }
        }
        // Not in the catalog, since it can't express a list.
        val codes = "fault_codes" to mapOf("name" to "Fault codes", "group" to ENGINE, "request" to FaultCodes.requests.joinToString())
        val pending = "fault_codes_pending" to mapOf("name" to "Fault codes, not sure yet", "group" to ENGINE, "request" to "7E0 07, 7E2 07")
        // The adapter's own, which asks the car nothing.
        val volts = "battery_12v" to mapOf("name" to "12 V battery, at the OBD port", "unit" to "V", "group" to BATTERY, "request" to "ATRV")
        return Json.obj(*(known + heard + codes + pending + volts).toTypedArray())
    }
}
