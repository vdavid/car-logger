package com.veszelovszki.car.core

import com.veszelovszki.car.elm.HeardLine
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

val realCatalog: Catalog by lazy { Catalog.parse(File("../../catalog/signals.json").readText()) }

/** Only on the owner's machine. */
val privateCatalog: String? by lazy { File("../../catalog/private/signals.json").takeIf { it.exists() }?.readText() }

@RunWith(RobolectricTestRunner::class) // For org.json
class DecoderTest {
    private val odometer = Ask.Query("7E0", "2128")

    private fun data(query: Ask.Query, vararg lines: String) =
        (Decoder.answer(query, lines.toList()) as Answer.Data).bytes.joinToString("") { "%02X".format(it) }

    private fun broken(query: Ask.Query, vararg lines: String) {
        val answer = Decoder.answer(query, lines.toList())
        assertTrue("${lines.toList()} gave $answer", answer is Answer.Broken)
    }

    /** The catalog's own golden cases, read from the Go test so the two decoders can't drift apart. */
    @Test fun `agrees with the reference decoder on every golden case`() {
        val cases = Regex("""\{key: "(\w+)", answer: "([0-9A-F ]+)"(?:, num: (-?[0-9.]+))?(?:, text: "(\w+)")?(?:, dropped: "([\w ]+)")?\}""")
            .findAll(File("../../catalog/validate/catalog_test.go").readText()).map { it.groupValues }.toList()
        assertTrue("found ${cases.size}", cases.size >= 30)
        for (groups in cases) {
            val (all, key, answer, num, text) = groups
            val dropped = groups[5]
            val request = realCatalog.requests.first { r -> r.signals.any { it.key == key } }
            val query = request.ask as Ask.Query
            val lines = frames(query.header, answer.replace(" ", ""), query.subAddress.orEmpty())
            val bytes = (Decoder.answer(query, lines) as Answer.Data).bytes
            when (val got = Decoder.value(request.signals.first { it.key == key }, bytes)) {
                is Decoded.Dropped -> assertTrue("$all: ${got.why}", dropped.isNotEmpty())
                is Decoded.Value -> {
                    assertEquals(all, "", dropped)
                    if (text.isNotEmpty()) assertEquals(all, text, got.reading.text)
                    else assertEquals(all, num.ifEmpty { "0" }.toDouble(), got.reading.num!!, 1e-6)
                }
            }
        }
    }

    /** Made-up answers for what only the private catalog knows, in a file next to it. */
    @Test fun `reads what the private catalog has worked out`() {
        val cases = JSONArray(File("../../catalog/private/golden.json").takeIf { it.exists() }?.readText() ?: return)
        val requests = Catalog.parse(File("../../catalog/signals.json").readText(), privateCatalog).requests
        for (case in List(cases.length()) { cases.getJSONObject(it) }) {
            val request = requests.first { r -> r.signals.any { it.key == case.getString("key") } }
            val query = request.ask as Ask.Query
            val bytes = (Decoder.answer(query, frames(query.header, case.getString("answer").replace(" ", ""), query.subAddress.orEmpty())) as Answer.Data).bytes
            when (val got = Decoder.value(request.signals.first { it.key == case.getString("key") }, bytes)) {
                is Decoded.Dropped -> assertTrue("$case: ${got.why}", case.has("dropped"))
                is Decoded.Value -> if (case.has("text")) assertEquals("$case", case.getString("text"), got.reading.text) else assertEquals("$case", case.getDouble("num"), got.reading.num!!, 0.05)
            }
        }
    }

    @Test fun `joins bits that stand apart, the highest first`() {
        fun signal(bits: String, more: String = "") = Catalog.parse(
            File("../../catalog/signals.json").readText(),
            """{"version": 1, "requests": [{"header": "7D5", "command": "21F1", "tier": "slow", "status": "tried", "source": "made up", "signals": [
                {"key": "kettle", "name": "Made up", "unit": "", $bits, "signed": false, "mul": 1, "div": 1, "add": 0 $more}]}]}""",
        ).requests.flatMap { it.signals }.first { it.key == "kettle" }
        val kettle = signal("\"bits\": [3, 8, 23]", """, "map": {"0": "cold", "4": "warm", "5": "hot"}""")
        fun read(vararg data: Int) = Decoder.value(kettle, ByteArray(data.size) { data[it].toByte() })
        fun text(vararg data: Int) = (read(*data) as Decoded.Value).reading.text
        assertEquals(listOf("cold", "warm", "hot"), listOf(text(0xEF, 0x7F, 0xFE), text(0x10, 0, 0), text(0x10, 0, 1)))
        assertTrue("unmapped", read(0, 0x80, 0) is Decoded.Dropped)
        assertTrue("too short", read(0x10, 0) is Decoded.Dropped)
        for (bad in listOf("[3]", "[3, 3]", "[-1, 3]")) assertThrows(bad, IllegalArgumentException::class.java) { signal("\"bits\": $bad") }
        assertThrows(IllegalArgumentException::class.java) { signal("\"bits\": [3, 8], \"bit_offset\": 3") }
    }

    @Test fun `reads single frames, padded or exact`() {
        assertEquals("05CCDB", data(odometer, "7E805612805CCDB"))
        assertEquals("05CCDB", data(odometer, "7E805612805CCDB0000"))
        assertEquals("7A", data(Ask.Query("7E0", "010D"), "7E803410D7A"))
    }

    @Test fun `picks its own ECU among several, also with their frames mixed`() {
        val speed = Ask.Query("7E0", "010D")
        assertEquals("7A", data(speed, "7EA03410D10", "7E803410D7A", "7EC037F0112"))
        val hybrid = frames("7E2", "6192" + "50000350800608" + "00".repeat(8))
        val engine = frames("7E0", "6192" + "11".repeat(15))
        assertEquals("50000350800608" + "00".repeat(8), data(Ask.Query("7E2", "2192"), *hybrid.zip(engine).flatMap { listOf(it.second, it.first) }.toTypedArray()))
        assertEquals(Answer.Silence, Decoder.answer(speed, listOf("7EA03410D10")))
    }

    @Test fun `behind 750, the sub-address comes first in every frame`() {
        val tires = Ask.Query("750", "2130", "2A")
        // From OBDb's 2018 Auris hybrid.
        val lines = arrayOf("7582A10076130A5A3A6", "7582A21A70000000000")
        assertEquals("A5A3A6A700", data(tires, *lines))
        assertEquals(Answer.Refused(0x12), Decoder.answer(tires, listOf("7582A037F2112")))
        assertEquals("another ECU behind 750", Answer.Silence, Decoder.answer(tires, listOf("75840037F2112")))
        broken(tires, lines[0])
        broken(tires, lines[1])
        broken(tires, "7582A")
        for (i in 3 until lines[0].length) {
            val answer = Decoder.answer(tires, listOf(lines[0].removeRange(i, i + 1), lines[1]))
            assertTrue("without character $i: $answer", answer !is Answer.Data)
        }
    }

    @Test fun `long answers keep counting past sequence 15`() {
        val payload = "6101" + (0 until 200).joinToString("") { "%02X".format(it) }
        assertEquals(payload.drop(4), data(Ask.Query("7E2", "2101"), *frames("7E2", payload).toTypedArray()))
    }

    @Test fun `a raw answer is kept whole, unless the server wouldn't take it`() {
        for (request in realCatalog.requests) for (signal in request.signals.filter { it.raw }) {
            assertEquals(Decoded.Value(Reading(signal.key, text = "00A5FF", isRaw = true)), Decoder.value(signal, byteArrayOf(0, 0xA5.toByte(), -1)))
            assertEquals(Decoded.Dropped("too long"), Decoder.value(signal, ByteArray(501)))
        }
    }

    @Test fun `refusals and silence aren't data`() {
        assertEquals(Answer.Refused(0x12), Decoder.answer(odometer, listOf("7E8037F2112")))
        assertEquals(Answer.Silence, Decoder.answer(odometer, listOf("NO DATA")))
        assertEquals(Answer.Silence, Decoder.answer(odometer, listOf("UNABLE TO CONNECT")))
        assertEquals("05CCDB", data(odometer, "7E8037F2178", "7E805612805CCDB"))
        broken(odometer, "7E8037F2178")
        // Another service's refusal.
        broken(odometer, "7E8037F0112")
    }

    @Test fun `anything cut, mangled, or mismatched yields nothing`() {
        broken(odometer, "7E805612805CC")
        broken(odometer, "7E805612805CCDB00")
        broken(odometer, "7E805612805CCD")
        broken(odometer, "7E805612#05CCDB")
        broken(odometer, "7E805612905CCDB")
        broken(odometer, "7E8026128")
        broken(odometer, "7E8006128")
        broken(odometer, "7E805612805CCDB", "<RX ERROR")
        broken(odometer, "7E805612805CCDB", "7E805612805CCDC")
        broken(odometer, "7E805612805CCDB", "STOPPED")
        broken(odometer, "?")
        val blocks = Ask.Query("7E2", "2192")
        val whole = frames("7E2", "6192" + "50000350800608" + "00".repeat(8))
        assertEquals(3, whole.size)
        broken(blocks, whole[0], whole[1])
        broken(blocks, whole[0], whole[2])
        broken(blocks, whole[0], whole[2], whole[1])
        broken(blocks, whole[1], whole[2])
        broken(blocks, whole[0], whole[1], whole[1], whole[2])
        broken(blocks, whole[0], whole[0], whole[1], whole[2])
        broken(blocks, whole[0], whole[1].dropLast(2), whole[2])
        assertTrue(Decoder.value(realCatalog.requests.first { it.ask == odometer }.signals[0], byteArrayOf(5, 0x12)) is Decoded.Dropped)
    }

    @Test fun `every single character lost or changed never gives a wrong odometer length`() {
        val line = "7E805612805CCDB"
        for (i in line.indices) {
            val answer = Decoder.answer(odometer, listOf(line.removeRange(i, i + 1)))
            assertTrue("without character $i: $answer", answer !is Answer.Data)
        }
    }

    @Test fun `a broadcast comes from the last whole frame`() {
        fun line(text: String, whole: Boolean = true) = HeardLine(0, text, whole)
        val lines = listOf(line("6201122"), line("6203344"), line("6215566"), line("62077", true), line("62088", false))
        assertEquals(0x77, Decoder.broadcast("620", lines)!![0].toInt())
        assertNull(Decoder.broadcast("620", listOf(line("STOPPED"), line("6200", true))))
    }

    @Test fun `the catalog refuses a sub-address that doesn't fit, and what it may not be asked`() {
        fun parse(subAddress: String, command: String) = Catalog.parse(
            File("../../catalog/signals.json").readText().replaceFirst(
                "\"requests\": [",
                """"requests": [{"header": "750", "sub_address": "$subAddress", "command": "$command", "tier": "once", "status": "candidate",
                    "source": "made up", "signals": [{"key": "raw_made_up", "name": "Made up", "raw": true}]},""",
            ),
        )
        for (value in 0..0xFF) {
            val subAddress = "%02X".format(value)
            if (value < 0x40 && value != 0x2A) assertThrows(subAddress, IllegalArgumentException::class.java) { parse(subAddress, "21F0") }
            else assertTrue(subAddress in parse(subAddress, "21F0").subAddresses)
        }
        for (bad in listOf("", "4", "c3", "C30", "2A ")) assertThrows(bad, IllegalArgumentException::class.java) { parse(bad, "21F0") }
        for ((subAddress, command) in listOf("C3" to "22A0AA", "C3" to "0100", "40" to "0104", "2A" to "03")) {
            assertThrows("$subAddress $command", IllegalArgumentException::class.java) { parse(subAddress, command) }
        }
        parse("40", "22A0AA")
    }

    private fun extra(header: String = "\"7D5\"", command: String = "22A0AA", tier: String = "once", status: String = "candidate", signal: String = """"raw": true""") =
        """{"version": 1, "requests": [{"header": $header, "command": "$command", "tier": "$tier", "status": "$status", "source": "made up",
            "signals": [{"key": "raw_made_up_$command", "name": "Made up", $signal}]}]}""".replace("raw_made_up_$command", "raw_made_up_${command.lowercase()}")

    @Test fun `a private catalog adds its candidates, and the public one wins`() {
        val public = File("../../catalog/signals.json").readText()
        val both = Catalog.parse(public, extra()).requests
        assertEquals(realCatalog.requests, both.dropLast(1))
        assertEquals("7D5 22A0AA", both.last().toString())
        assertEquals(realCatalog.requests, Catalog.parse(public, extra(header = "\"7E0\"", command = "2128")).requests)
        for (behind in listOf("2A", "C3")) Catalog.parse(public, extra("\"750\", \"sub_address\": \"$behind\"", "21F0"))
        val numbers = """"bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0"""
        assertEquals("one that's worked out needn't be raw", "raw_made_up_22a0aa", Catalog.parse(public, extra(status = "tried", tier = "quick", signal = numbers)).requests.last().signals.single().key)
        for (bad in listOf(
            extra(tier = "fast"), extra(command = "04"), extra(command = "3BA700"), extra(signal = numbers),
            extra("\"750\", \"sub_address\": \"C3\""), extra("\"750\", \"sub_address\": \"3C\"", "21F0"),
        )) assertThrows(bad, IllegalArgumentException::class.java) { Catalog.parse(public, bad) }
    }

    @Test fun `a split needs a signal that can settle it`() {
        val public = File("../../catalog/signals.json").readText()
        fun split(text: String = "a/b", by: String = "mil", says: String = "off") = extra(status = "tried", signal = """"bit_offset": 0, "bit_length": 8, "signed": false,
            "mul": 1, "div": 1, "add": 0, "map": {"1": "a/b"}, "split": {"text": "$text", "standing": "a", "otherwise": "b", "by": "$by", "says": "$says"}""")
        assertEquals("a", Catalog.parse(public, split()).requests.last().signals.single().split!!.standing)
        for (bad in listOf(split(text = "a"), split(by = "rpm"), split(by = "nothing"), split(by = "raw_made_up_22a0aa"), split(says = "maybe"))) {
            assertThrows(bad, IllegalArgumentException::class.java) { Catalog.parse(public, bad) }
        }
    }

    @Test fun `a value that isn't stored needs the raw answer next to it`() {
        val public = File("../../catalog/signals.json").readText()
        val numbers = """"bit_offset": 0, "bit_length": 8, "signed": false, "mul": 1, "div": 1, "add": 0"""
        assertThrows(IllegalArgumentException::class.java) { Catalog.parse(public, extra(status = "tried", signal = """$numbers, "stored": false""")) }
        val blocks = realCatalog.requests.single { "$it" == "7E2 2181" }
        assertEquals(listOf(true) + List(8) { false }, blocks.signals.map { it.isStored })
        val decoded = Decoder.value(blocks.signals[8], ByteArray(16) { if (it % 2 == 0) 0x50 else 0 }) as Decoded.Value
        assertEquals("hv_block_8_v", decoded.reading.key)
        assertFalse(decoded.reading.isStored)
    }

    /** Passes without the file, as in any clone but the owner's. */
    @Test fun `the owner's private catalog fits the public one`() {
        val private = privateCatalog ?: return
        assertTrue(Catalog.parse(File("../../catalog/signals.json").readText(), private).requests.size > realCatalog.requests.size)
    }

    @Test fun `the catalog refuses what the app may never send`() {
        val good = File("../../catalog/signals.json").readText()
        assertTrue(good.contains("\"2128\""))
        for (bad in listOf("04", "0604", "0802", "3BA700", "ATMA", "2128\\r04", "21 28")) {
            try {
                Catalog.parse(good.replace("\"2128\"", "\"$bad\""))
                throw AssertionError("took $bad")
            } catch (_: IllegalArgumentException) {
            }
        }
    }
}
