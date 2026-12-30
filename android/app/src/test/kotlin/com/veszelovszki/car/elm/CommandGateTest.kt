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

    /** What an adapter may take a text for that lost one run of its characters, wherever that is. */
    private fun cutShort(text: String) = text.indices.flatMap { from -> (from + 1..text.length).map { to -> text.removeRange(from, to) } }.toSet()

    @Test fun `the tester address is F1, or what the catalog has behind 750`() {
        val all = (0..0xFF).map { "%02X".format(it) }.toSet()
        for (value in all) {
            if (value == "F1") allowed("ATTA$value") else refused("ATTA$value")
            val fits = value.toInt(16) >= 0x40 || value == "2A"
            assertEquals(value, fits, CommandGate.check("ATTA$value", all) is GateResult.Allowed)
            assertEquals("nobody asks it", value == "F1", CommandGate.check("ATTA$value", setOf("2B", "3A", "04")) is GateResult.Allowed)
        }
        assertEquals(GateResult.Allowed("ATTA40"), CommandGate.check("at ta 40", setOf("40")))
        for (bad in listOf("ATTA", "ATTA4", "ATTA400", "ATTA4004", "ATTA40\r04", "ATTAG1", "ATTA F1 04", "ATTA*")) {
            assertTrue(bad, CommandGate.check(bad, setOf("40", "4", "", "400", "4004", "G1", "F104")) is GateResult.Refused)
        }
    }

    @Test fun `a tester address that lost some characters is nothing that changes the car, or what gets sent`() {
        val sends = Regex("AT(CAF0|PP|WM|FCS|CEA|SH|SP|TP|MA|CSM0|BI|RTR|KW|IIA|JE|JS|V1).*")
        for (value in listOf("2A") + (0x40..0xFF).map { "%02X".format(it) }) for (left in cutShort("ATTA$value")) {
            if (left.startsWith("AT")) assertTrue("ATTA$value to $left", !sends.matches(left))
            // An odd last digit is a count of answers. A lone digit asks for nothing.
            else if (left.length >= 2 && left.all { it in "0123456789ABCDEF" }) {
                assertTrue("ATTA$value to $left", left.take(2).toInt(16).let { it >= 0x40 || it == 0x2A })
            }
        }
    }

    /** What the first two hex digits of whatever is left would mean. */
    private fun isHarmful(left: String) = left.length >= 2 && left.all { it in "0123456789ABCDEF" } &&
        left.take(2).toInt(16) !in setOf(0x00, 0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x20, 0x21, 0x22, 0x3F) + (0x40..0xFF)

    @Test fun `a filter that could be a harmful service when cut is refused, all others pass`() {
        for (command in listOf("ATCF", "ATCM", "ATCRA")) for (value in 0..0x7FF) {
            val text = command + "%03X".format(value)
            assertEquals(text, cutShort(text).none(::isHarmful), CommandGate.check(text) is GateResult.Allowed)
        }
        for (bad in listOf("040", "110", "140", "2E0", "2F0", "300", "310", "3B0", "004", "611", "014", "62E")) listOf("ATCF", "ATCM", "ATCRA").forEach { refused(it + bad) }
        listOf("ATCF800", "ATCRAFFF", "ATCF18DAF110", "ATCM1FFFFFFF", "ATCRA18DAF110").forEach(::refused)
    }

    @Test fun `every group of IDs has a filter that covers it, stays below the diagnostic answers, and passes the gate`() {
        val groups = (0 until 0x700 step 16).map { it to 16 } + (0 until 0x700).map { it to 1 } + listOf(0x600 to 0x40, 0x488 to 4, 0x410 to 4)
        for ((base, size) in groups) {
            val filter = Filter.ofGroup(base, size)!!
            val through = (0..0x7FF).filter { it in filter }
            assertEquals(filter.size, through.size)
            assertTrue("%03X %s".format(base, filter), (base until base + size).all { it in filter } && through.last() < 0x700 && filter.size <= maxOf(64, size))
            allowed("ATCF%03X".format(filter.id))
            allowed("ATCM%03X".format(filter.mask))
            // Down to where it can't be split, all of them are fine, and nothing gets lost.
            var parts = listOf(filter)
            while (true) {
                val next = parts.flatMap { part -> part.halves()?.toList() ?: listOf(part) }
                if (next == parts) break
                parts = next
                assertTrue(through.all { id -> parts.any { id in it } } && parts.all { Filter.isSafe(it.id) && Filter.isSafe(it.mask) })
            }
        }
        assertEquals(null, Filter.ofGroup(0x7E0, 16))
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
