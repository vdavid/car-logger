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
        allowed("0 1\t0 0", "0100")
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
        "ATAT1", "ATSH7C0", "ATSHDA10F1", "ATCRA", "ATCRA7C8", "ATCF7C8", "ATCM7FF", "ATFCSH7C0", "ATFCSD300000",
        "ATFCSM1", "ATMA", "ATCSM1",
    ).forEach { allowed(it) }

    @Test fun `refuses AT commands that could change what gets sent`() = listOf(
        "AT", "ATCAF0", "ATFCSD0104", "ATFCSD04", "ATFCSD30000004", "ATWM0104", "ATPP24SV00", "ATSPA", "ATSPB",
        "ATSPC", "ATCSM0", "ATCSM", "ATCSM2", "ATMA04", "ATMR04", "ATMT04", "ATBI", "ATCEA04", "ATSH", "ATSH7E", "ATZ04", "ATRTR", "ATE1", "ATAL", "ATCRA7C80",
    ).forEach(::refused)

    @Test fun `allows two sub-addresses, and no other`() {
        listOf("ATCEA", "ATCEA2A", "ATCEA40", "ATFCSD2A300000", "ATFCSD40300000").forEach { allowed(it) }
        for (value in (0..0xFF) - setOf(0x2A, 0x40)) refused("ATCEA%02X".format(value))
        for (value in (0..0xFF) - setOf(0x2A, 0x40, 0x30)) refused("ATFCSD%02X300000".format(value))
        listOf("ATCEA2", "ATCEA2A04", "ATCEA402A", "ATFCSD2A", "ATFCSD2A3000", "ATFCSD2A300001", "ATFCSD2A30000004", "ATFCSD2A040000")
            .forEach(::refused)
    }
}
