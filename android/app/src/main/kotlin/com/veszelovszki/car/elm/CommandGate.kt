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
 * - `ATFCSD` sets bytes that get sent as is, so only real flow control frames (`30 ..`) are allowed.
 * - `ATMA` and `ATCSM1` listen silently. `ATCSM0` would acknowledge other computers' frames, so it's out.
 *   Only [ElmSession.listen] may use `ATMA`, since the adapter keeps listening until something stops it.
 * - `ATCEA` puts its byte in front of the length byte. With `ATCEA01`, an ECU that doesn't expect that would read our byte as
 *   the length and our length as the service: a four-byte request would become service 04. So only 2A and 40 are allowed, the
 *   tire pressure and body ECUs behind header 750. Neither is a valid length byte of a single frame, so any other ECU ignores
 *   the frame. Only [ElmSession.requestBehind750] may use it.
 * - `ATWM`, `ATPP`, and protocols A–C also reach raw or reformatted sending. They stay out.
 */
object CommandGate {
    private val readOnlyServices = setOf("01", "02", "03", "07", "09", "0A", "21", "22")

    /** A single CAN frame carries at most seven payload bytes. */
    private const val MAX_HEX_DIGITS = 14

    private val hex = Regex("[0-9A-F]+")

    private val atCommands = listOf(
        // Init, identify, and voltage
        "ATZ", "ATWS", "ATD", "ATI", "AT@1", "ATRV",
        // Output format
        "ATE0", "ATL[01]", "ATS[01]", "ATH[01]", "ATCAF1",
        // Protocol and timing
        "ATSPA?[0-9]", "ATTPA?[0-9]", "ATDPN?", "ATPC", "ATST[0-9A-F]{2}", "ATAT[0-2]",
        // Header
        "ATSH([0-9A-F]{3}|[0-9A-F]{6})", "ATCP[0-9A-F]{2}",
        // Flow control
        "ATCFC1", "ATFCSM[0-2]", "ATFCSH([0-9A-F]{3}|[0-9A-F]{6}|[0-9A-F]{8})", "ATFCSD30([0-9A-F]{2}){0,2}",
        // Sub-addresses behind header 750, literally these and no pattern
        "ATCEA2A", "ATCEA40", "ATCEA", "ATFCSD2A300000", "ATFCSD40300000",
        // Receive filter
        "ATAR", "ATCRA([0-9A-F]{3}|[0-9A-F]{8})?", "ATC[FM]([0-9A-F]{3}|[0-9A-F]{8})",
        // Passive listening
        "ATMA", "ATCSM1",
    ).map(::Regex)

    fun check(raw: String): GateResult {
        // Before any case mapping, so no exotic character can turn into an ASCII one.
        if (raw.any { it != '\t' && it !in ' '..'~' }) {
            return GateResult.Refused("control or non-ASCII character")
        }
        val command = raw.filterNot { it == ' ' || it == '\t' }
            .map { if (it in 'a'..'z') it - 32 else it }
            .joinToString("")

        return when {
            // A bare CR makes the adapter repeat its last command.
            command.isEmpty() -> GateResult.Refused("empty command")
            command.startsWith("AT") ->
                if (atCommands.any { it.matches(command) }) GateResult.Allowed(command)
                else GateResult.Refused("AT command not on the allowlist")
            !hex.matches(command) -> GateResult.Refused("neither AT nor hex")
            command.length % 2 != 0 -> GateResult.Refused("odd number of hex digits")
            command.take(2) !in readOnlyServices ->
                GateResult.Refused("service ${command.take(2)} is not read-only")
            command.length > MAX_HEX_DIGITS -> GateResult.Refused("longer than seven bytes")
            else -> GateResult.Allowed(command)
        }
    }
}
