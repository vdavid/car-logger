package com.veszelovszki.car.elm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CommandGateTest {
    private fun allowed(raw: String, normalized: String = raw) =
        assertEquals(raw, GateResult.Allowed(normalized), CommandGate.check(raw))

    private fun refused(raw: String) =
        assertTrue("should refuse '$raw'", CommandGate.check(raw) is GateResult.Refused)

    @Test fun `allows read-only services`() =
        listOf("0100", "020C00", "03", "0600", "06A2", "07", "0902", "0A", "2101", "22F190").forEach { allowed(it) }

    @Test fun `refuses every other service, with and without data`() {
        val readOnly = setOf(0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0A, 0x21, 0x22)
        for (service in (0..0xFF) - readOnly) {
            val hex = "%02X".format(service)
            refused(hex)
            refused(hex + "01")
            refused(hex.lowercase())
        }
    }

    @Test fun `service 06 reads one self-test at a time, and none that looks like a service that changes something`() {
        for (test in (0..0xFF) - setOf(0x04, 0x08)) allowed("06%02X".format(test))
        listOf("06", "0604", "0608", "06 04", "060100", "0601A2", "06A2040000").forEach(::refused)
    }

    @Test fun `normalizes spacing and case`() {
        allowed(" 01 0c ", "010C")
        allowed("at sh 7e0", "ATSH7E0")
        allowed("aTz", "ATZ")
        refused("0 4")
        refused(" 1 4 ff")
        refused("a t p p 2 4 o n")
    }

    @Test fun `refuses control and non-ASCII characters`() =
        listOf("0100\r04", "0100\n04", "0100\r", "\r04", "ATZ\r04", "01\u000000", "０100", "010\u0131", "AT\u017F0")
            .forEach(::refused)

    @Test fun `refuses malformed input`() =
        listOf("", "  ", "0", "010", "104", "01G0", "0100;04", "hello", "STI", "0102030405060708").forEach(::refused)

    @Test fun `allows the AT commands we need`() = listOf(
        "ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0", "ATSP6", "ATDPN", "ATRV", "ATI", "AT@1", "ATST64",
        "ATAT1", "ATSH7C0", "ATSH7DF", "ATCRA", "ATCRA7C8", "ATCF7C8", "ATCM7FF", "ATFCSH7C0", "ATFCSD300000",
        "ATFCSM1", "ATMA", "ATCSM1",
    ).forEach { allowed(it) }

    @Test fun `refuses AT commands that could change what gets sent`() = listOf(
        "AT", "ATCAF0", "ATFCSD0104", "ATFCSD04", "ATFCSD30000004", "ATWM0104", "ATPP24SV00", "ATSPA", "ATSPB",
        "ATSPC", "ATCSM0", "ATCSM", "ATCSM2", "ATMA04", "ATMR04", "ATMT04", "ATBI", "ATCEA04", "ATSH", "ATSH7E", "ATZ04", "ATRTR", "ATE1", "ATAL", "ATCRA7C80",
    ).forEach(::refused)

    @Test fun `a sub-address can't look like a frame type, apart from 2A`() {
        allowed("ATCEA")
        for (value in 0..0xFF) {
            val hex = "%02X".format(value)
            val fits = value >= 0x40 || value == 0x2A
            if (fits) allowed("ATCEA$hex") else refused("ATCEA$hex")
            // 30 is the plain flow control frame, for ECUs with a header of their own.
            if (fits) allowed("ATFCSD${hex}300000") else if (value != 0x30) refused("ATFCSD${hex}300000")
        }
        listOf("ATCEA4", "ATCEA4004", "ATCEA402A", "ATFCSD40", "ATFCSD4030", "ATFCSD403000", "ATFCSD40300001", "ATFCSD4030000004", "ATFCSD40040000", "ATFCSD40013000")
            .forEach(::refused)
    }

    @Test fun `plain flow control is one fixed frame, since behind 750 its first byte is a sub-address`() {
        allowed("ATFCSD300000")
        listOf("ATFCSD30", "ATFCSD3000", "ATFCSD300104", "ATFCSD300001", "ATFCSD300100", "ATFCSD30000000").forEach(::refused)
    }

    @Test fun `a tab is refused, also inside a header`() = listOf("7\tE0", "ATSH7\tE0", "01\t00", "\t0100").forEach(::refused)

    @Test fun `only headers of diagnostics, and none of 29 bits`() {
        for (id in 0..0x7FF) "%03X".format(id).let { if (id >= 0x700) allowed("ATSH$it") else refused("ATSH$it") }
        listOf("ATSHDA10F1", "ATSH18DA10F1", "ATCP18", "ATFCSH2E4", "ATFCSHDA10F1", "ATFCSH18DA10F1").forEach(::refused)
    }

    @Test fun `three bytes are the most that any request has`() =
        listOf("010C0D05", "21010203", "22F190F1", "0201000000", "09020304050607").forEach(::refused)
}
