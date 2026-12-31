package com.veszelovszki.car.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * The results of the car's own self-tests, service 06. The server reads them by the same rules (selftests.go), and `catalog/self-tests-golden.json` holds the
 * two together. Asking for one starts nothing: the car runs them by itself while driving.
 */
object SelfTests {
    /**
     * [monitor], [test], and [scale] are in hex, as in SAE J1979. [unit] is empty for a plain number, and null for a scale that nobody here knows: then the numbers are as the
     * car sent them. A limit is null where the car has none. [passed] is null for a test that hasn't run, whose numbers are all 0.
     */
    data class Result(
        val monitor: String, val test: String, val scale: String, val unit: String?,
        val value: Double, val min: Double?, val max: Double?, val passed: Boolean?,
    ) {
        fun json(ts: Long): JSONObject = JSONObject().put("ts", ts).put("monitor", monitor).put("test", test).put("scale", scale)
            .putOpt("unit", unit).put("value", value).putOpt("min", min).putOpt("max", max).putOpt("passed", passed)
    }

    private class Scale(val unit: String, val mul: Double, val div: Double = 1.0, val add: Double = 0.0)

    /** SAE J1979's unit and scaling IDs. From 80 up, the numbers are signed. */
    private val scales = mapOf(
        0x01 to Scale("", 1.0), 0x02 to Scale("", 1.0, 10.0), 0x03 to Scale("", 1.0, 100.0), 0x04 to Scale("", 1.0, 1000.0), 0x05 to Scale("", 305.0, 1e7),
        0x06 to Scale("", 305.0, 1e6), 0x07 to Scale("rpm", 1.0, 4.0), 0x08 to Scale("km/h", 1.0, 100.0), 0x09 to Scale("km/h", 1.0),
        0x0A to Scale("mV", 122.0, 1000.0), 0x0B to Scale("V", 1.0, 1000.0), 0x0C to Scale("V", 1.0, 100.0), 0x0D to Scale("mA", 1.0, 256.0),
        0x0E to Scale("A", 1.0, 1000.0), 0x0F to Scale("A", 1.0, 100.0), 0x10 to Scale("ms", 1.0), 0x11 to Scale("ms", 100.0), 0x12 to Scale("s", 1.0),
        0x13 to Scale("mΩ", 1.0), 0x14 to Scale("Ω", 1.0), 0x15 to Scale("kΩ", 1.0), 0x16 to Scale("°C", 1.0, 10.0, -40.0),
        0x17 to Scale("kPa", 1.0, 100.0), 0x18 to Scale("kPa", 117.0, 1e4), 0x19 to Scale("kPa", 79.0, 1000.0), 0x1A to Scale("kPa", 1.0), 0x1B to Scale("kPa", 10.0),
        0x1C to Scale("°", 1.0, 100.0), 0x1D to Scale("°", 1.0, 2.0), 0x1E to Scale("", 305.0, 1e7), 0x1F to Scale("", 1.0, 20.0), 0x20 to Scale("", 1.0, 256.0),
        0x21 to Scale("mHz", 1.0), 0x22 to Scale("Hz", 1.0), 0x23 to Scale("kHz", 1.0), 0x24 to Scale("", 1.0), 0x25 to Scale("km", 1.0),
        0x27 to Scale("g/s", 1.0, 100.0), 0x28 to Scale("g/s", 1.0), 0x2F to Scale("%", 1.0, 100.0),
        0x81 to Scale("", 1.0), 0x82 to Scale("", 1.0, 10.0), 0x83 to Scale("", 1.0, 100.0), 0x84 to Scale("", 1.0, 1000.0), 0x85 to Scale("", 305.0, 1e7),
        0x86 to Scale("", 305.0, 1e6), 0x8A to Scale("mV", 122.0, 1000.0), 0x8B to Scale("V", 1.0, 1000.0), 0x8C to Scale("V", 1.0, 100.0),
        0x8D to Scale("mA", 1.0, 256.0), 0x8E to Scale("A", 1.0, 1000.0), 0x90 to Scale("ms", 1.0), 0x96 to Scale("°C", 1.0, 10.0),
        0x99 to Scale("kPa", 1.0, 10.0), 0x9C to Scale("°", 1.0, 100.0), 0x9D to Scale("°", 1.0, 2.0), 0xA8 to Scale("g/s", 1.0), 0xAF to Scale("%", 1.0, 100.0),
        0xFC to Scale("kPa", 1.0, 100.0), 0xFD to Scale("kPa", 1.0, 1000.0),
    )
    val knownScales: Set<Int> get() = scales.keys

    /** The monitor, the test, and the scale, then two bytes each for the value, the minimum, and the maximum. */
    private const val RECORD_BYTES = 9

    /** [data] is a whole answer without its echo, so the first record lacks its [monitor]. Empty unless all of it adds up. */
    fun read(monitor: Int, data: ByteArray): List<Result> {
        val all = byteArrayOf(monitor.toByte()) + data
        if (all.size % RECORD_BYTES != 0) return emptyList()
        val records = all.toList().chunked(RECORD_BYTES) { record -> record.map { it.toInt() and 0xFF } }
        return if (records.any { it[0] != monitor }) emptyList() else records.map(::result)
    }

    private fun result(record: List<Int>): Result {
        val isSigned = record[2] >= 0x80
        fun raw(i: Int) = (record[i] shl 8 or record[i + 1]).let { if (isSigned) it.toShort().toInt() else it }
        val known = scales[record[2]]
        val scale = known ?: Scale("", 1.0)
        fun scaled(raw: Int) = raw * scale.mul / scale.div + scale.add
        val (value, min, max) = listOf(raw(3), raw(5), raw(7))
        val hasRun = value != 0 || min != 0 || max != 0
        fun hex(i: Int) = "%02X".format(record[i])
        return Result(
            hex(0), hex(1), hex(2), known?.unit, scaled(value),
            min = if (hasRun && min != if (isSigned) -0x8000 else 0) scaled(min) else null,
            max = if (hasRun && max != if (isSigned) 0x7FFF else 0xFFFF) scaled(max) else null,
            passed = if (hasRun) value in min..max else null,
        )
    }

    /** The results in the raw answers that are still on this phone, oldest first. One that only repeats the last one is left out, since the car keeps a result until the test runs again. */
    fun json(answers: List<Triple<Long, String, String>>): JSONArray {
        val last = HashMap<String, Double>()
        val all = JSONArray()
        for ((ts, key, hex) in answers) {
            val monitor = key.takeLast(2).toIntOrNull(16) ?: continue
            val data = try { ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() } } catch (_: NumberFormatException) { continue }
            for (result in read(monitor, data)) if (last.put(result.monitor + result.test, result.value) != result.value) all.put(result.json(ts))
        }
        return all
    }
}
