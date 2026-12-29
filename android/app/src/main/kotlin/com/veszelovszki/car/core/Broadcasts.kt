package com.veszelovszki.car.core

import com.veszelovszki.car.elm.HeardLine

/**
 * What the camera and the radar tell the dashboard, from the frames [Capture] hears: road signs, lane lines, and the car ahead.
 * The layouts are from opendbc (MIT, `toyota_2017_ref_pt.dbc` and `_toyota_2017.dbc`), and nobody has seen these frames on this
 * car yet. They aren't in the catalog, since [Poller] would then listen for each of them by itself.
 *
 * A DBC file names a value's top bit as byte * 8 + 7 for a byte's first bit. Ours count from the frame's first bit:
 * [bit]. Its result fits what's known of 0x0B4, where `47|16` is the speed in bytes 5 and 6.
 */
object Broadcasts {
    fun bit(dbc: Int) = dbc / 8 * 8 + 7 - dbc % 8

    private fun words(key: String, name: String, start: Int, length: Int, vararg map: Pair<Long, String>) =
        Signal(key, bit(start), length, signed = false, mul = 1.0, div = 1.0, add = 0.0, map = map.toMap(), name = name)

    private fun raw(start: Int, length: Int = 8) =
        Signal("raw", bit(start), length, signed = false, mul = 1.0, div = 1.0, add = 0.0)

    private val lines = arrayOf(0L to "none", 1L to "solid", 2L to "faded", 3L to "orange")

    /** The ones that are a value of one frame as it is. */
    private val plain = mapOf(
        "412" to listOf(
            words("lane_left", "Lane line on the left", 5, 2, *lines),
            words("lane_right", "Lane line on the right", 3, 2, *lines),
            words("lane_departure", "Lane departure warning", 9, 2, 0L to "none", 1L to "warning", 2L to "unavailable", 3L to "warning with beeps"),
        ),
        "411" to listOf(words("collision_warning", "Collision warning", 4, 1, 0L to "off", 1L to "on")),
        "2E6" to listOf(
            Signal("lead_m", bit(7), 13, signed = false, mul = 0.05, div = 1.0, add = 0.0, min = 0.0, max = 300.0, name = "Distance to the car ahead", unit = "m"),
            // m/s in the frame.
            Signal(
                "lead_kmh", bit(23), 12, signed = true, mul = 0.09, div = 1.0, add = 0.0, min = -180.0, max = 180.0,
                name = "Speed of the car ahead, compared to ours", unit = "km/h",
            ),
        ),
    )

    private val extras = mapOf(0 to "none", 4 to "wet", 5 to "rain", 15 to "other")
    private const val SPEED_SIGN = 1
    private val signs = mapOf(
        2 to "end of all limits", 7 to "end of all limits", 16 to "highway", 17 to "end of highway", 18 to "motorway", 19 to "end of motorway",
        20 to "town", 21 to "end of town", 22 to "pedestrian area", 23 to "end of pedestrian area", 65 to "no overtaking", 66 to "no overtaking",
        67 to "end of no overtaking", 81 to "no right turn", 97 to "stop", 105 to "yield", 113 to "stop", 114 to "yield", 129 to "no entry",
        138 to "no entry", 145 to "no entry",
    )

    /** For All readings. By request, and in the order to show. */
    val signals: Map<String, List<Signal>> = mapOf(
        "489" to listOf(
            raw(23).copy(key = "speed_limit_kmh", name = "Speed limit", unit = "km/h"),
            raw(55).copy(key = "speed_limit_extra_kmh", name = "Speed limit under a condition", unit = "km/h"),
            raw(27, 4).copy(key = "speed_limit_extra", name = "Condition of that speed limit"),
        ),
        "48A" to listOf(raw(7).copy(key = "road_sign", name = "Road sign")),
    ) + plain

    fun readings(heard: List<HeardLine>): List<Reading> {
        fun frame(id: String) = Decoder.broadcast(id, heard)
        val decoded = plain.flatMap { (id, signals) ->
            val data = frame(id) ?: return@flatMap emptyList()
            signals.mapNotNull { (Decoder.value(it, data) as? Decoded.Value)?.reading }
        }
        return decoded + frame("489")?.let(::limits).orEmpty() + listOfNotNull(frame("48A")?.let(::sign))
    }

    /** Null when the frame is too short for it. */
    private fun number(data: ByteArray, start: Int, length: Int = 8): Int? =
        ((Decoder.value(raw(start, length), data) as? Decoded.Value)?.reading?.num)?.toInt()

    /** The first sign is the limit. The second one is another limit, for rain or a wet road. */
    private fun limits(data: ByteArray): List<Reading> = listOfNotNull(
        limit("speed_limit_kmh", number(data, 7), number(data, 23)),
        limit("speed_limit_extra_kmh", number(data, 39), number(data, 55)),
        number(data, 27, 4)?.let { extras[it] }?.let { Reading("speed_limit_extra", text = it) },
    )

    /** `none` takes the last one down. `unknown` too: the car then shows a sign that nobody here can read. */
    private fun limit(key: String, sign: Int?, value: Int?): Reading? = when {
        sign == null || value == null -> null
        sign == 0 || value == 255 -> Reading(key, text = "none")
        sign != SPEED_SIGN || value > 199 -> Reading(key, text = "unknown")
        else -> Reading(key, num = value.toDouble())
    }

    /** Two of them fit in the frame. Speed signs are the other frame's business. */
    private fun sign(data: ByteArray): Reading? {
        val seen = listOf(number(data, 7) ?: return null, number(data, 39) ?: return null).filter { it != 0 && it != SPEED_SIGN }
        return Reading("road_sign", text = seen.firstNotNullOfOrNull(signs::get) ?: if (seen.isEmpty()) "none" else "unknown")
    }
}
