package com.veszelovszki.car.core

/**
 * Stored codes (service 03) and pending ones (07) from the engine and hybrid ECUs, as one `fault_codes` text. Empty text
 * means that the ECUs said "none". Without their word there's no text at all.
 */
class FaultCodes {
    private sealed interface Said
    private data class Codes(val codes: List<String>) : Said
    private data object Refused : Said
    private data object Nothing : Said

    private val said = LinkedHashMap<Request, Said>()

    /** Why there's no text, once all four were asked. */
    val missing: String? get() =
        if (said.size < requests.size || text() != null) null
        else said.filterValues { it !is Codes }.keys.joinToString { "$it" } + " didn't say"

    /** The text so far, or null while it's unknown. */
    fun heard(request: Request, answer: Answer): String? {
        val before = said[request]
        said[request] = when (answer) {
            is Answer.Data -> decode(answer.bytes)?.let(::Codes)
            is Answer.Refused -> if (answer.isFinal) Refused else null
            else -> null
        } ?: before.takeIf { it is Codes && it.codes.isNotEmpty() } ?: Nothing // A code doesn't go away by silence.
        return if (said.size < requests.size) null else text()
    }

    /** Those that the car has seen once and isn't sure about yet, or null while that's unknown. They're in the other text too. */
    val pendingText: String? get() {
        val answers = pending.map { said[it] }
        val codes = answers.filterIsInstance<Codes>()
        return if (answers.any { it == null || it == Nothing } || codes.isEmpty()) null else codes.flatMap { it.codes }.distinct().take(MAX_CODES).joinToString(",")
    }

    private fun text(): String? {
        val codes = requests.flatMap { (said[it] as? Codes)?.codes.orEmpty() }.distinct()
        val allSaid = requests.all { said[it] is Codes || said[it] == Refused && it in pending }
        return if (codes.isNotEmpty() || allSaid) codes.take(MAX_CODES).joinToString(",") else null
    }

    companion object {
        /** Six characters each, and a sample's text holds 1,000. */
        private const val MAX_CODES = 160
        private fun request(header: String, service: String) =
            Request(Ask.Query(header, service), Tier.once, Status.standard, emptyList())

        private val stored = listOf(request("7E0", "03"), request("7E2", "03"))
        private val pending = listOf(request("7E0", "07"), request("7E2", "07"))
        val requests = stored + pending

        /** [data] is the number of codes, then two bytes each. Null if it isn't that. */
        fun decode(data: ByteArray): List<String>? {
            val count = data[0].toInt() and 0xFF
            val end = 1 + 2 * count
            if (data.size < end || data.drop(end).any { it.toInt() != 0 }) return null
            return (1 until end step 2)
                .map { ((data[it].toInt() and 0xFF) shl 8) or (data[it + 1].toInt() and 0xFF) }
                .filter { it != 0 }
                .map { "PCBU"[it shr 14] + "%d%03X".format((it shr 12) and 3, it and 0xFFF) }
        }
    }
}
