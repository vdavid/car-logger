package com.veszelovszki.car.core

import com.veszelovszki.car.elm.HeardLine

sealed interface Answer {
    /** The bytes after the service and PID echo. */
    class Data(val bytes: ByteArray) : Answer

    /** The ECU said no, with this ISO 14229 code. */
    data class Refused(val code: Int) : Answer {
        /** It doesn't have the service, the request, or the range. Others, like "busy", may pass. */
        val isFinal get() = code in setOf(0x11, 0x12, 0x31)
    }

    /** Nobody answered, for example `NO DATA`. */
    data object Silence : Answer

    /** Something came, and it isn't a whole, matching answer. */
    data class Broken(val why: String) : Answer
}

/** Exactly one of [num] and [text]. With [isRaw], the text is a whole answer. Without [isStored], it's in such a one already. */
data class Reading(val key: String, val num: Double? = null, val text: String? = null, val isRaw: Boolean = false, val isStored: Boolean = true)

sealed interface Decoded {
    data class Value(val reading: Reading) : Decoded
    data class Dropped(val why: String) : Decoded
}

/**
 * Reads the adapter's lines with headers on, spaces off, and formatting on (`ATH1`, `ATS0`, `ATCAF1`), which still
 * shows the ISO-TP length bytes. Anything doubtful yields nothing. `catalog/validate/catalog.go` is the reference for [value].
 */
object Decoder {
    /** An 11-bit CAN ID and one to eight bytes. */
    private val frame = Regex("([0-7][0-9A-F]{2})((?:[0-9A-F]{2}){1,8})")
    private val nobody = setOf("NO DATA", "UNABLE TO CONNECT", "CAN ERROR", "BUS INIT: ERROR", "BUS INIT: ...ERROR")

    /** Whether any ECU said anything, even a refusal. */
    fun carSpoke(lines: List<String>) = lines.any { frame.matches(it) }

    fun answer(query: Ask.Query, lines: List<String>): Answer {
        if (lines.all { it in nobody }) return Answer.Silence
        // An unreadable line could be a mangled frame of this very answer, so the rest can't be trusted either.
        val frames = lines.map { frame.matchEntire(it) ?: return Answer.Broken("unreadable line \"$it\"") }
        val expectedId = "%03X".format(query.header.toInt(16) + 8)
        // Behind 750, every frame starts with the ECU's sub-address, which leaves seven bytes.
        val prefix = query.subAddress.orEmpty()
        val own = frames.filter { it.groupValues[1] == expectedId && it.groupValues[2].startsWith(prefix) }
            .map { bytes(it.groupValues[2].drop(prefix.length)) }
        if (own.isEmpty()) return Answer.Silence
        if (own.any { it.isEmpty() }) return Answer.Broken("an empty frame")

        val command = bytes(query.command)
        val service = command[0]
        val echo = command.copyOf().also { it[0] = (service + 0x40).toByte() }
        val messages = (reassemble(own, 8 - prefix.length / 2) ?: return Answer.Broken("incomplete frames"))
            // 7F xx 78 means "wait for it", and the real answer follows.
            .filterNot { it.size == 3 && it[0] == NEGATIVE && it[1] == service && it[2].toInt() == 0x78 }
        val message = messages.singleOrNull() ?: return Answer.Broken("${messages.size} answers")
        return when {
            message.size == 3 && message[0] == NEGATIVE && message[1] == service ->
                Answer.Refused(message[2].toInt() and 0xFF)
            message.size > echo.size && message.copyOf(echo.size).contentEquals(echo) ->
                Answer.Data(message.copyOfRange(echo.size, message.size))
            else -> Answer.Broken("an answer to something else")
        }
    }

    /** The CAN ID and the bytes of a whole frame, as the adapter printed them. */
    fun frame(line: HeardLine): Pair<String, String>? =
        if (line.whole) frame.matchEntire(line.text)?.let { it.groupValues[1] to it.groupValues[2] } else null

    /** The latest whole frame under [canId]. */
    fun broadcast(canId: String, lines: List<HeardLine>): ByteArray? = lines.asReversed().firstNotNullOfOrNull { line ->
        frame(line)?.takeIf { (id, _) -> id == canId }?.let { (_, data) -> bytes(data) }
    }

    /** ISO 15765-2, with [full] bytes in a whole frame. Returns null unless every message is complete and in order. */
    private fun reassemble(frames: List<ByteArray>, full: Int): List<ByteArray>? {
        val messages = mutableListOf<ByteArray>()
        var pending: ByteArray? = null
        var filled = 0
        var next = 1
        for (bytes in frames) {
            val low = bytes[0].toInt() and 0x0F
            when ((bytes[0].toInt() and 0xF0) shr 4) {
                0 -> {
                    if (pending != null || low !in 1 until full || !holds(bytes, low, full)) return null
                    messages += bytes.copyOfRange(1, 1 + low)
                }
                1 -> {
                    if (pending != null || bytes.size != full) return null
                    val total = (low shl 8) or (bytes[1].toInt() and 0xFF)
                    if (total < full) return null
                    pending = ByteArray(total).also { bytes.copyInto(it, 0, 2) }
                    filled = full - 2
                    next = 1
                }
                2 -> {
                    val message = pending ?: return null
                    val rest = minOf(full - 1, message.size - filled)
                    if (low != next || !holds(bytes, rest, full)) return null
                    bytes.copyInto(message, filled, 1, 1 + rest)
                    filled += rest
                    next = (next + 1) % 16
                    if (filled == message.size) {
                        messages += message
                        pending = null
                    }
                }
                else -> return null
            }
        }
        return if (pending == null) messages else null
    }

    /** One length byte and [payload] bytes, exact or padded to a full frame. Any other size lost something on the way. */
    private fun holds(frame: ByteArray, payload: Int, full: Int) = frame.size == payload + 1 || frame.size == full

    /**
     * The service 06 record with this test and unit ID, from its value on. [data] starts after the monitor's ID, which comes
     * again in front of every further record. Null unless exactly one fits in an answer that adds up.
     */
    private fun record(id: String, data: ByteArray): ByteArray? {
        if (data.size % RECORD_BYTES != RECORD_BYTES - 1) return null
        val records = (0..data.size / RECORD_BYTES).map { data.copyOfRange(it * RECORD_BYTES, it * RECORD_BYTES + RECORD_BYTES - 1) }
        return records.singleOrNull { it.copyOf(2).contentEquals(bytes(id)) }?.copyOfRange(2, RECORD_BYTES - 1)
    }

    fun value(signal: Signal, data: ByteArray): Decoded =
        if (signal.record == null) read(signal, data)
        else record(signal.record, data)?.let { read(signal, it) } ?: Decoded.Dropped("no record ${signal.record}")

    private fun read(signal: Signal, data: ByteArray): Decoded {
        if (signal.raw) {
            if (data.size > MAX_RAW_BYTES) return Decoded.Dropped("too long")
            return Decoded.Value(Reading(signal.key, text = data.joinToString("") { "%02X".format(it) }, isRaw = true))
        }
        val bits = signal.bits ?: (signal.bitOffset until signal.bitOffset + signal.bitLength).toList()
        if (bits.max() >= data.size * 8) return Decoded.Dropped("the answer is too short")
        var raw = 0L
        for (bit in bits) {
            raw = (raw shl 1) or ((data[bit / 8].toInt() shr (7 - bit % 8)) and 1).toLong()
        }
        if (signal.signed && (raw shr (signal.bitLength - 1)) == 1L) raw -= 1L shl signal.bitLength
        if (raw == signal.nullRaw) return Decoded.Dropped("null")
        if (signal.map.isNotEmpty()) {
            val text = signal.map[raw] ?: return Decoded.Dropped("unmapped $raw")
            return Decoded.Value(Reading(signal.key, text = text, isStored = signal.isStored))
        }
        val num = raw * signal.mul / signal.div + signal.add
        if (!num.isFinite() || signal.min != null && num < signal.min || signal.max != null && num > signal.max) {
            return Decoded.Dropped("$num is out of range")
        }
        return Decoded.Value(Reading(signal.key, num = num, isStored = signal.isStored))
    }

    private fun bytes(hex: String) = ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

    private const val NEGATIVE: Byte = 0x7F

    /** Monitor, test, and unit ID, then two bytes each for the value, the minimum, and the maximum. */
    private const val RECORD_BYTES = 9

    /** The server takes texts up to 1,000 characters. */
    private const val MAX_RAW_BYTES = 500
}
