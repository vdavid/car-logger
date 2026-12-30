package com.veszelovszki.car.elm

sealed interface GateResult {
    /** [command] is the normalized form, and the only form that may go to the adapter. */
    data class Allowed(val command: String) : GateResult
    data class Refused(val reason: String) : GateResult
}

/**
 * The read-only safety gate. Every command to the adapter passes [check]; anything not listed is refused.
 *
 * The AT list is part of the safety, since some AT commands change what later hex MEANS or carry raw payloads:
 * - `ATCAF0` makes the first byte a length: the harmless `0104` (engine load) would become service 04,
 *   which clears fault codes. Only `ATCAF1` is allowed.
 * - `ATFCSD` sets bytes that get sent as is, so only one is allowed, `30 00 00`: go on, without a pause. With other bytes,
 *   `30 01 04`, an ECU at sub-address 30 behind header 750 would read service 04.
 * - `ATMA` and `ATCSM1` listen silently. `ATCSM0` would acknowledge other computers' frames, so it's out.
 *   Only [ElmSession.listen] may use `ATMA`, since the adapter keeps listening until something stops it.
 * - `ATSH` takes only the diagnostic headers, 7xx. Anything else, like 2E4, is a message that computers send each other while driving.
 *   Nothing here uses 29-bit headers. Behind 750, the first byte says who's meant, so without `ATCEA` our length byte would: `02 01 04` tells
 *   the ECU at sub-address 02 to clear its fault codes. So [ElmSession] never uses that header on its own.
 * - `ATCEA` puts its byte in front of the length byte. With `ATCEA01`, an ECU that doesn't expect that would read our byte as
 *   the length and our length as the service: a four-byte request would become service 04. So the byte must not look like the start of
 *   a frame. ISO 15765-2 puts the frame's type in the high four bits, 0 to 3 are taken, and a receiver has to ignore the others. So 40 to FF are
 *   allowed, and 2A, the tire pressure ECU: a consecutive frame, dropped when nothing came before it.
 *   Only [ElmSession.requestBehind750] may use it, and only for what the catalog has. As a second lock it sends two-byte requests of service 21, or to 2A
 *   and 40 also three-byte ones of service 22, so our length byte is always 02 or 03. An ECU that breaks the standard could then do no harm:
 *   - One that takes the low four bits of our byte for a length sees our length byte as the service: 02 and 03 only read.
 *   - One that looks at only the low two bits of the type sees, for 4, 8, and C, the same. For 5, 9, and D, it sees the start of a long message
 *     that never goes on. For 6, A, and E, it's a consecutive frame, and for 7, B, and F, flow control: neither means anything on its own.
 *   - Our flow control frame, `XX 30 00 00`, goes out only after the ECU that was asked started a long answer. Read either way, it's at most
 *     service 30 with ID 00 and option 00, which hands control back to the car and moves nothing.
 * - `ATTA` sends nothing by itself, and with 11-bit IDs its byte never goes out: it says which first byte an answer has to have while `ATCEA` is on. An
 *   ELM327 drops all others, and expects F1. Toyota's ECUs behind 750 put their own sub-address there, so without it they look silent. Allowed are F1, which is how
 *   it was, and the sub-addresses that the caller has in its catalog, as far as `ATCEA` takes them. Only [ElmSession.requestBehind750] may use it. If a run
 *   of its characters gets lost, what's left is no command that changes what gets sent, or a lone byte that is no service below 40, apart from 2A, which reads.
 * - `ATWM`, `ATPP`, and protocols A–C also reach raw or reformatted sending. They stay out.
 *
 * No request has more than three bytes, since nothing uses longer ones.
 *
 * **One lost or doubled character must not make a request that changes something** ([couldTurnInto]). An ELM327 takes the last of an odd number of digits as a count of answers, so
 * `0142` without its 1 is `04`, answered twice: it clears fault codes. Spaces ahead cover only what gets lost at the beginning. So all of `014x`, `024x`, `064x`, and `094x` is
 * out, and `0142` (12 V) and `0146` (outside temperature) with it, and so is every pair of values in one question that starts with `010`: `010D0C` could be `10 D0`.
 * A request that only its first two digits make dangerous, like a bare `14` out of `2141`, is let through: ISO 14229 and ISO 14230 want parameters there, and an ECU refuses it without.
 *
 * Service 06 reads the stored results of the car's self-tests. It starts none: services 05 and 08 would, and they're out. It can't turn
 * into something else in any state that the list above leaves reachable:
 * - With `ATCAF1`, the adapter puts the length in front, so 06 is always the service. Only `ATCAF0` would make it a length, with
 *   the self-test's number as the service: `0604` would clear fault codes, exactly as `0104` would.
 * - Behind 750, service 06 never goes out.
 * - An adapter that swallows the first character would get `601`, which asks for nothing. Swallowing two would leave the number alone.
 *   [ElmSession] never sends to a busy adapter, and puts spaces ahead, which is what prevents both. As another lock, 06 takes exactly one self-test,
 *   and never number 04, whose digits are a whole command that clears fault codes, or 08, the service that runs tests.
 */
object CommandGate {
    private val readOnlyServices = setOf("01", "02", "03", "06", "07", "09", "0A", "21", "22")

    private const val MAX_HEX_DIGITS = 6

    /** Services that change something, and how many bytes the shortest whole request of each may have. 04 and 37 stand alone, and 2 is on the safe side for some. */
    private val changing = listOf("08", "10", "11", "14", "27", "28", "2E", "2F", "30", "31", "34", "35", "36", "3B", "3D", "85").associateWith { 2 } + mapOf("04" to 1, "37" to 1)

    /** What an adapter would send in place of [hex] with one character lost or doubled, if that changes something. */
    private fun couldTurnInto(hex: String): String? = hex.indices.asSequence()
        .flatMap { i -> sequenceOf(hex.removeRange(i, i + 1), hex.take(i + 1) + hex.drop(i)) }
        .map { it.dropLast(it.length % 2) } // The count.
        .find { sent -> changing[sent.take(2)].let { it != null && sent.length >= 2 * it } }

    private val hex = Regex("[0-9A-F]+")
    private val selfTest = Regex("06(?!04|08)[0-9A-F]{2}")

    private val atCommands = listOf(
        // Init, identify, and voltage
        "ATZ", "ATWS", "ATD", "ATI", "AT@1", "ATRV",
        // Output format
        "ATE0", "ATL[01]", "ATS[01]", "ATH[01]", "ATCAF1",
        // Protocol and timing
        "ATSPA?[0-9]", "ATTPA?[0-9]", "ATDPN?", "ATPC", "ATST[0-9A-F]{2}", "ATAT[0-2]",
        // Header
        "ATSH7[0-9A-F]{2}",
        // Flow control
        "ATCFC1", "ATFCSM[0-2]", "ATFCSH7[0-9A-F]{2}", "ATFCSD300000",
        // Sub-addresses behind header 750: nothing that could pass for a frame type
        "ATCEA(2A|[4-9A-F][0-9A-F])?", "ATFCSD(2A|[4-9A-F][0-9A-F])300000",
        // Receive filter
        "ATAR", "ATCRA",
        // Passive listening
        "ATMA", "ATCSM1",
    ).map(::Regex)

    /** The three digits must pass [Filter.isSafe]: `ATCF040` without its first four characters is `040`, which clears fault codes. */
    private val filter = Regex("AT(?:CRA|CF|CM)([0-7][0-9A-F]{2})")

    private val testerAddress = Regex("ATTA(2A|[4-9A-F][0-9A-F])")

    /** [subAddresses] are those that the caller may ask. Without any, `ATTA` can only be set back to F1. */
    fun check(raw: String, subAddresses: Set<String> = emptySet()): GateResult {
        // Before any case mapping, so no exotic character can turn into an ASCII one. A tab is one too.
        if (raw.any { it !in ' '..'~' }) {
            return GateResult.Refused("control or non-ASCII character")
        }
        val command = raw.filterNot { it == ' ' }
            .map { if (it in 'a'..'z') it - 32 else it }
            .joinToString("")

        return when {
            // A bare CR makes the adapter repeat its last command.
            command.isEmpty() -> GateResult.Refused("empty command")
            command.startsWith("AT") ->
                if (atCommands.any { it.matches(command) } || filter.matchEntire(command)?.let { Filter.isSafe(it.groupValues[1].toInt(16)) } == true || testerAddress.matches(command) && (command == "ATTAF1" || command.drop(4) in subAddresses)) GateResult.Allowed(command)
                else GateResult.Refused("AT command not on the allowlist")
            !hex.matches(command) -> GateResult.Refused("neither AT nor hex")
            command.length % 2 != 0 -> GateResult.Refused("odd number of hex digits")
            command.take(2) !in readOnlyServices ->
                GateResult.Refused("service ${command.take(2)} is not read-only")
            command.startsWith("06") && !selfTest.matches(command) -> GateResult.Refused("06 takes one self-test, and not 04 or 08")
            command.length > MAX_HEX_DIGITS -> GateResult.Refused("longer than three bytes")
            couldTurnInto(command) != null -> GateResult.Refused("with one character lost or doubled it could be ${couldTurnInto(command)}, which changes something")
            else -> GateResult.Allowed(command)
        }
    }
}
