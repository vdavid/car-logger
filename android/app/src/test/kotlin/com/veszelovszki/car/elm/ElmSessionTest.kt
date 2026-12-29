package com.veszelovszki.car.elm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Answers each CR-terminated command from [script]. Unknown ones get `OK`, a null answer means silence. */
private class FakeAdapter(
    private val script: Map<String, String?> = emptyMap(),
    /** The answer to a space that a time-out sends. */
    private val onSpace: String? = null,
    /** The answer to anything with spaces ahead of it. */
    private val spaced: String? = null,
) {
    /** Without the spaces ahead of it, as an ELM327 sees it. */
    val sent = CopyOnWriteArrayList<String>()
    val typed = CopyOnWriteArrayList<String>()
    private val bytes = LinkedBlockingQueue<Int>()
    private val command = StringBuilder()
    @Volatile var onCommand: (String) -> Unit = {}

    fun push(text: String) = text.forEach { bytes.put(it.code) }
    fun disconnect() = bytes.put(-1)

    val input = object : InputStream() {
        override fun read(): Int = bytes.take()
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            val byte = read()
            if (byte < 0) return -1
            b[off] = byte.toByte()
            return 1
        }
    }

    val output = object : OutputStream() {
        override fun write(b: ByteArray, off: Int, len: Int) {
            if (String(b, off, len) == " ") {
                sent += " "
                onSpace?.let(::push)
            } else super.write(b, off, len)
        }

        override fun write(b: Int) {
            if (b != '\r'.code) {
                command.append(b.toChar())
            } else {
                val text = command.toString().also { command.clear() }
                val line = text.trimStart()
                typed += text
                sent += line
                onCommand(line)
                val answer = if (spaced != null && text != line) spaced else if (line in script) script[line] else "OK\r\r>"
                answer?.let(::push)
            }
        }
    }
}

class ElmSessionTest {
    private val quick = ElmTimeouts(atMs = 300, obdMs = 300, resyncMs = 300, strayMs = 100)

    private fun session(adapter: FakeAdapter, events: MutableList<ElmEvent> = mutableListOf()) =
        ElmSession(adapter.input, adapter.output, quick, subAddresses = setOf("2A", "40", "C3")) { synchronized(events) { events += it } }

    private fun ready(adapter: FakeAdapter) = session(adapter).also { it.send("ATCAF1") }

    @Test fun `initializes in order and identifies the adapter`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ATZ\r\r\rELM327 v1.5\r\r>", "ATE0" to "ATE0\rOK\r\r>"))
        assertEquals("ELM327 v1.5", session(adapter).initialize())
        assertEquals(listOf("ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0", "ATI"), adapter.sent)
    }

    @Test fun `init fails when the reset isn't confirmed, since the old settings may still be on`() {
        for (answer in listOf("OK\r\r>", "?\r\r>", "STOPPED\r\r>")) {
            val adapter = FakeAdapter(mapOf("ATZ" to answer))
            assertThrows(IOException::class.java) { session(adapter).initialize() }
            assertEquals(listOf("ATZ", "ATZ"), adapter.sent)
        }
    }

    @Test fun `spaces go ahead of every hex request, unless the adapter can't take them`() {
        val reset = "ELM327 v1.5\r\r>"
        val adapter = FakeAdapter(mapOf("ATZ" to reset, "ATI" to reset, "0100" to "7E8064100BE3FA813\r\r>"))
        val session = session(adapter).also { it.initialize() }
        session.request("7E0", "0100")
        assertEquals("    0100", adapter.typed.last())
        assertEquals("ATSH7E0", adapter.typed.dropLast(1).last())

        val picky = FakeAdapter(mapOf("ATZ" to reset), spaced = "?\r\r>")
        session(picky).also { it.initialize() }.request("7E0", "0100")
        assertEquals("0100", picky.typed.last())
    }

    @Test fun `an echo with the spaces in it goes away too`() {
        val adapter = FakeAdapter(mapOf("0100" to "    0100\r7E8064100BE3FA813\r\r>"))
        assertEquals(listOf("7E8064100BE3FA813"), ready(adapter).send("0100").lines)
    }

    @Test fun `a prompt in the middle of a line doesn't end the answer`() {
        for (answer in listOf("7E803410>D32\r\r>", ">7E803410D32\r\r>", "7E803410D32>\r\r>", "SEARCHING...>7E803410D32\r\r>")) {
            val session = ready(FakeAdapter(mapOf("010D" to answer)))
            assertEquals(answer, listOf("7E803410D32"), session.send("010D").lines)
        }
        // Cut off for good: that's a time-out, and never a short answer.
        assertTrue(ready(FakeAdapter(mapOf("010D" to "7E803410>"), onSpace = "STOPPED\r\r>")).send("010D").timedOut)
    }

    @Test fun `a personal answer reaches the caller, and never an event`() {
        val adapter = FakeAdapter(
            mapOf(
                "21F0" to "7E81012A61F0AABBCC\r7E821DDEEFF00112233\r\r>", "21F1" to "7582A0361F1AA\r\r>", "21F2" to "7E8037F2112\r\r>",
                "21F3" to "7E8 garbled AABB\r\r>", "21F4" to null,
            ),
            onSpace = "STOPPED\r\r>",
        )
        val events = mutableListOf<ElmEvent>()
        val session = ElmSession(
            adapter.input, adapter.output, quick, setOf("2A"), personal = setOf("7E0 21F0", "750/2A 21F1", "7E0 21F2", "7E0 21F3", "7E0 21F4"),
        ) { synchronized(events) { events += it } }
        session.send("ATCAF1")
        val replies = listOf(
            session.request("7E0", "21F0"), session.requestFiltered("7E0", "21F0"), session.send("21F0"), session.requestBehind750("2A", "21F1"),
            session.request("7E0", "21F3"),
        )
        assertTrue(replies.all { it.isPersonal && it.lines.first().contains("AA") && it.shownLines.none { line -> "AA" in line } })
        assertFalse("AA" in events.joinToString())
        assertTrue(ElmReply.HIDDEN in events.joinToString())
        assertEquals("a refusal says nothing", listOf("7E8037F2112"), session.request("7E0", "21F2").shownLines)
        assertFalse("someone else's answer to the same request", session.request("7E2", "21F2").isPersonal)
    }

    @Test fun `header 750 needs a sub-address, everywhere`() {
        val adapter = FakeAdapter()
        val session = ready(adapter)
        for (ask in listOf<() -> Any>(
            { session.request("750", "0104") }, { session.requestFiltered("750", "2101") }, { session.send("ATSH750") }, { session.send("at sh 750") },
            { session.send("ATFCSD40300000") }, { session.request("2E4", "0100") }, { session.request("DA10F1", "0100") },
        )) assertThrows(CommandRefused::class.java) { ask() }
        assertEquals(listOf("ATCAF1"), adapter.sent)
    }

    @Test fun `init fails when a setting isn't confirmed`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>", "ATCAF1" to "?\r\r>"))
        assertThrows(IOException::class.java) { session(adapter).initialize() }
    }

    @Test fun `strips echo and SEARCHING, on its own line or not`() {
        val adapter = FakeAdapter(
            mapOf(
                "0100" to "0100\rSEARCHING...\r7E8064100BE3FA813\r\r>",
                "010C" to "SEARCHING...7E804410C1AF8\r\r>",
            ),
        )
        val session = ready(adapter)
        assertEquals(listOf("7E8064100BE3FA813"), session.send("01 00").lines)
        assertEquals(listOf("7E804410C1AF8"), session.send("010c").lines)
    }

    @Test fun `passes NO DATA through`() {
        val reply = ready(FakeAdapter(mapOf("2101" to "NO DATA\r\r>"))).send("2101")
        assertEquals(listOf("NO DATA"), reply.lines)
        assertFalse(reply.timedOut)
    }

    @Test fun `keeps every frame of a multi-frame answer`() {
        val frames = listOf("7E8101449020131", "7E82131443447503030", "7E82252353542313233")
        val adapter = FakeAdapter(mapOf("0902" to frames.joinToString("\r\n", postfix = "\r\n\r\n>")))
        assertEquals(frames, ready(adapter).send("0902").lines)
    }

    @Test fun `a timeout interrupts the adapter and the session stays usable`() {
        val adapter = FakeAdapter(mapOf("2101" to null), onSpace = "STOPPED\r\r>")
        val session = ready(adapter)
        assertTrue(session.send("2101").timedOut)
        assertEquals(" ", adapter.sent.last())
        assertEquals(listOf("OK"), session.send("ATRV").lines)
    }

    @Test fun `an adapter that stays silent ends the session`() {
        val session = ready(FakeAdapter(mapOf("2101" to null)))
        assertTrue(session.send("2101").timedOut)
        assertTrue(session.isClosed)
        assertThrows(IOException::class.java) { session.send("ATRV") }
    }

    @Test fun `a disconnect fails the request in flight`() {
        val adapter = FakeAdapter(mapOf("0100" to null))
        val session = ready(adapter)
        adapter.onCommand = { adapter.disconnect() }
        assertThrows(IOException::class.java) { session.send("0100") }
        session.awaitClosed()
    }

    @Test fun `refused commands never reach the adapter`() {
        val adapter = FakeAdapter()
        val events = mutableListOf<ElmEvent>()
        val session = session(adapter, events)
        assertThrows(CommandRefused::class.java) { session.send("04") }
        assertThrows(CommandRefused::class.java) { session.request("7E0", "14FF00") }
        assertThrows(CommandRefused::class.java) { session.request("7E0\r04", "0100") }
        assertEquals(emptyList<String>(), adapter.sent)
        assertEquals(3, events.count { it is ElmEvent.Refused })
    }

    @Test fun `hex needs confirmed formatting, also after a reset`() {
        val adapter = FakeAdapter()
        val session = session(adapter)
        assertThrows(CommandRefused::class.java) { session.send("0104") }
        session.send("ATCAF1")
        session.send("0104")
        session.send("ATZ")
        assertThrows(CommandRefused::class.java) { session.send("0104") }
        assertEquals(listOf("ATCAF1", "0104", "ATZ"), adapter.sent)
    }

    @Test fun `the header is set again only when it may have changed`() {
        val answers = mutableMapOf<String, String?>("010D" to "7E803410D10\r\r>", "2101" to "7EA0361017F\r\r>", "2130" to "NO DATA\r\r>")
        val adapter = FakeAdapter(answers, onSpace = "STOPPED\r\r>")
        val session = ready(adapter)
        /** What asking for the speed sends. */
        fun speed(): List<String> {
            val before = adapter.sent.size
            session.request("7E0", "010D")
            return adapter.sent.drop(before)
        }
        val bare = listOf("010D")
        val whole = listOf("ATSH7E0", "010D")
        assertEquals("nothing is known yet", whole, speed())
        assertEquals(bare, speed())
        session.request("7E2", "2101")
        assertEquals("another ECU", whole, speed())
        session.requestFiltered("7B0", "2103")
        assertEquals("a filtered one", whole, speed())
        session.requestBehind750("2A", "2130")
        assertEquals("behind 750", whole, speed())
        session.listen("620", 5)
        assertEquals("listening leaves it", bare, speed())
        session.send("ATRV")
        assertEquals("a question too", bare, speed())
        session.send("ATSH7E2")
        assertEquals("by hand", whole, speed())
        session.send("ATZ")
        session.send("ATCAF1")
        assertEquals("a reset", whole, speed())
        for ((what, answer) in mapOf("nobody" to "NO DATA\r\r>", "another ECU" to "7EA03410D10\r\r>", "a restart" to "ELM327 v2.1\r\r>", "a hang" to null)) {
            answers["010D"] = answer
            speed()
            answers["010D"] = "7E803410D10\r\r>"
            assertEquals("answered by $what", whole, speed())
            assertEquals(bare, speed())
        }
    }

    @Test fun `concurrent requests keep header and payload together, one in flight`() {
        val adapter = FakeAdapter()
        val session = ready(adapter)
        val inFlight = AtomicBoolean()
        val overlap = AtomicBoolean()
        adapter.onCommand = {
            if (!inFlight.compareAndSet(false, true)) overlap.set(true)
            Thread.sleep(1)
            inFlight.set(false)
        }
        val headers = listOf("7E0", "7E2", "7C0", "7B0")
        headers.map { header ->
            thread { repeat(10) { session.request(header, "21" + header.takeLast(2)) } }
        }.forEach { it.join() }

        val pairs = adapter.sent.drop(1).chunked(2)
        assertEquals(40, pairs.size)
        assertTrue(pairs.all { (header, hex) -> hex == "21" + header.takeLast(2) })
        assertFalse(overlap.get())
    }

    /** Starts listening on ATMA, and says [heard] at once. */
    private fun listener(heard: String, onStop: String? = "STOPPED\r\r>", more: Map<String, String?> = emptyMap()) =
        FakeAdapter(mapOf("ATMA" to heard, "" to onStop) + more)

    @Test fun `listens under one ID, stops with a CR, and restores the filter`() {
        val adapter = listener("6201080400000000\r6201080500000000\r620108")
        val reply = session(adapter).listen("620", 50)
        assertEquals(listOf("ATCSM1", "ATCRA620", "ATMA", "", "ATAR"), adapter.sent)
        assertEquals(listOf("6201080400000000", "6201080500000000", "620108STOPPED"), reply.lines.map { it.text })
        assertEquals("a cut frame is marked", listOf(true, true, false), reply.lines.map { it.whole })
        assertTrue(reply.lines[0].offsetMs < 50 && reply.lines[2].offsetMs >= 50)
        assertFalse(reply.bufferFull)
    }

    @Test fun `hears nothing on a quiet bus, also on a clone without silent mode`() {
        val adapter = listener("", more = mapOf("ATCSM1" to "?\r\r>"))
        val session = session(adapter)
        assertEquals(listOf("STOPPED"), session.listen("620", 50).lines.map { it.text })
        assertEquals(listOf("OK"), session.send("ATRV").lines)
    }

    @Test fun `a full buffer is reported and ends the listening early`() {
        val adapter = listener("6201080400000000\rBUFFER FULL\r\r>")
        val reply = session(adapter).listen("620", 5_000)
        assertTrue(reply.bufferFull)
        assertEquals(listOf("6201080400000000", "BUFFER FULL"), reply.lines.map { it.text })
        assertTrue(reply.millis < 2_000)
        assertEquals(listOf("ATCSM1", "ATCRA620", "ATMA", "ATAR"), adapter.sent)
    }

    @Test fun `a busy bus can't stretch the listening`() {
        val adapter = listener("")
        val session = session(adapter)
        val feeding = AtomicBoolean(true)
        val feeder = thread { while (feeding.get()) adapter.push("6201080400000000\r") }
        thread { Thread.sleep(200); feeding.set(false); feeder.join(); adapter.push("STOPPED\r\r>") }
        val start = System.nanoTime()
        try { session.listen("620", 100) } catch (_: IOException) {}
        assertTrue((System.nanoTime() - start) / 1_000_000 < 2_000)
        feeding.set(false)
    }

    @Test fun `a connection dropped while listening fails and ends the session`() {
        val adapter = listener("6201080400000000\r")
        val session = session(adapter)
        adapter.onCommand = { if (it == "ATMA") thread { Thread.sleep(20); adapter.disconnect() } }
        assertThrows(IOException::class.java) { session.listen("620", 5_000) }
        assertTrue(session.isClosed)
    }

    /** David's adapter ignores a space, and waiting for that took 700 ms of every listen. */
    @Test fun `stopping takes no longer than the adapter's answer`() {
        val adapter = listener("6201080400000000\r")
        val session = ElmSession(adapter.input, adapter.output)
        val start = System.nanoTime()
        assertEquals(listOf("6201080400000000", "STOPPED"), session.listen("620", 50).lines.map { it.text })
        assertTrue((System.nanoTime() - start) / 1_000_000 < 400)
        assertFalse(session.isClosed)
    }

    @Test fun `listens to a group of IDs, and restores the filter`() {
        val adapter = listener("1C40102\r")
        val session = session(adapter)
        assertEquals(listOf("1C40102", "STOPPED"), session.listen(0x1C0, 0x7F0, 50).lines.map { it.text })
        assertEquals(listOf("ATCSM1", "ATCF1C0", "ATCM7F0", "ATMA", "", "ATCRA", "ATAR"), adapter.sent)
        for ((id, mask) in listOf(-1 to 0, 0x800 to 0x7F0, 0 to 0x800)) {
            assertThrows(CommandRefused::class.java) { session.listen(id, mask, 50) }
        }
    }

    /** The buffer fills up as the CR goes out, so the CR starts the listening again. */
    @Test fun `an adapter that listens on takes the restore as the stop, and gets it again`() {
        val adapter = listener("6201080400000000\r", onStop = "BUFFER FULL\r\r>6201080400000000\r")
        val session = session(adapter)
        var asked = 0
        adapter.onCommand = { if (it == "ATAR" && asked++ == 0) adapter.push("STOPPED\r\r>") }
        session.listen("620", 50)
        assertEquals(2, asked)
        assertFalse(session.isClosed)
    }

    /** David's adapter, 2026-12-28: `ATSP0 answered []`, and polling that lost every answer until it paused. */
    @Test fun `a late second prompt doesn't shift the answers after it`() {
        val adapter = FakeAdapter(
            mapOf("010D" to ">7E803410D00\r\r>", "010C" to "\r\r>7E804410C0000\r\r>", "2128" to ">\r>7E805612805CDCF\r\r>"),
        )
        val session = ready(adapter)
        assertEquals(listOf("7E803410D00"), session.send("010D").lines)
        assertEquals(listOf("7E804410C0000"), session.send("010C").lines)
        assertEquals(listOf("7E805612805CDCF"), session.send("2128").lines)
        assertEquals(listOf("OK"), session.send("ATRV").lines)
    }

    @Test fun `a late second prompt doesn't end the listening`() {
        val adapter = listener(">6201080400000000\r>62010805>00000000\r")
        val reply = session(adapter).listen("620", 80)
        assertTrue(reply.millis >= 80)
        assertEquals(listOf("6201080400000000", "6201080500000000", "STOPPED"), reply.lines.map { it.text })
        assertEquals(listOf("ATCSM1", "ATCRA620", "ATMA", "", "ATAR"), adapter.sent)
    }

    @Test fun `an adapter that only prompts gives an empty answer soon, and the session goes on`() {
        val session = ready(FakeAdapter(mapOf("010D" to ">")))
        assertEquals(emptyList<String>(), session.send("010D").lines)
        assertFalse(session.isClosed)
    }

    @Test fun `an adapter that won't stop listening ends the session`() {
        val adapter = listener("", onStop = null)
        val session = session(adapter)
        assertThrows(IOException::class.java) { session.listen("620", 50) }
        assertTrue(session.isClosed)
    }

    @Test fun `the filter is restored after an error, and a failed restore ends the session`() {
        val refusing = listener("", more = mapOf("ATCRA620" to "?\r\r>"))
        val session = session(refusing)
        assertThrows(IOException::class.java) { session.listen("620", 50) }
        assertEquals(listOf("ATCSM1", "ATCRA620", "ATAR"), refusing.sent)
        assertFalse(session.isClosed)

        val stuck = session(listener("", more = mapOf("ATAR" to "?\r\r>")))
        stuck.listen("620", 50)
        assertTrue(stuck.isClosed)
    }

    @Test fun `only listen may monitor, for one ID and a bounded time`() {
        val adapter = FakeAdapter()
        val session = session(adapter)
        assertThrows(CommandRefused::class.java) { session.send("ATMA") }
        assertThrows(CommandRefused::class.java) { session.send("at ma") }
        assertThrows(CommandRefused::class.java) { session.request("7E0", "ATMA") }
        for (id in listOf("", "62", "6200", "62G", "620\r", "00000620")) {
            assertThrows(CommandRefused::class.java) { session.listen(id, 50) }
        }
        for (millis in listOf(-1L, 0L, 30_001L)) {
            assertThrows(CommandRefused::class.java) { session.listen("620", millis) }
        }
        assertEquals(emptyList<String>(), adapter.sent)
    }

    private val behind750 = listOf(
        "ATSH750", "ATCRA758", "ATFCSH750", "ATFCSD2A300000", "ATFCSM1", "ATCEA2A", "2101", "ATCEA", "ATFCSM0", "ATAR", "ATSH7DF",
    )

    @Test fun `asks behind 750, and leaves nothing of it`() {
        val adapter = FakeAdapter(mapOf("2101" to "7582A0661010203\r\r>"))
        val session = ready(adapter)
        assertEquals(listOf("7582A0661010203"), session.requestBehind750("2A", "2101").lines)
        assertEquals(behind750, adapter.sent.drop(1))
        session.requestBehind750("40", "2101")
        assertTrue("ATCEA40" in adapter.sent && "ATFCSD40300000" in adapter.sent)
        val before = adapter.sent.size
        session.requestBehind750("C3", "21F0")
        assertEquals(behind750.map { it.replace("2A", "C3").replace("2101", "21F0") }, adapter.sent.drop(before))
        session.requestBehind750("40", "22F0AA")
        assertFalse(session.isClosed)
    }

    private fun batch(session: ElmSession, vararg hexes: String) =
        mutableListOf<ElmReply>().also { replies -> session.requestBehind750("2A", hexes.toList()) { replies += it } }

    private fun around(vararg hexes: String) = behind750.takeWhile { it != "2101" } + hexes + behind750.dropWhile { it != "2101" }.drop(1)

    @Test fun `several questions behind 750 share one setup`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to "7582A037F2112\r\r>", "21F2" to "7582A0361F202\r\r>"))
        val session = ready(adapter)
        assertEquals(listOf("21F0", "21F1", "21F2"), batch(session, "21F0", "21F1", "21F2").map { it.command })
        assertEquals(around("21F0", "21F1", "21F2"), adapter.sent.drop(1))
        assertFalse(session.isClosed)
    }

    @Test fun `only an answer from the right ECU lets the next question of a batch out`() {
        for (answer in listOf("NO DATA\r\r>", "?\r\r>", "758400361F001\r\r>", "7E80361F001\r\r>", "ELM327 v2.1\r\r>", null)) {
            val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to answer), onSpace = "STOPPED\r\r>")
            val session = ready(adapter)
            assertEquals("$answer", listOf("21F0", "21F1"), batch(session, "21F0", "21F1", "21F2").map { it.command })
            assertEquals("$answer", around("21F0", "21F1"), adapter.sent.drop(1) - " ")
            assertFalse(session.isClosed)
        }
    }

    @Test fun `a batch that ends badly ends the session, and keeps the answers so far`() {
        val stuck = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "ATCEA" to "?\r\r>"))
        val session = ready(stuck)
        assertEquals(1, batch(session, "21F0").size)
        assertTrue(session.isClosed)

        val leaving = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to null))
        leaving.onCommand = { if (it == "21F1") leaving.disconnect() }
        val left = ready(leaving)
        val replies = mutableListOf<ElmReply>()
        assertThrows(IOException::class.java) { left.requestBehind750("2A", listOf("21F0", "21F1", "21F2")) { replies += it } }
        assertEquals(listOf("21F0"), replies.map { it.command })
        assertFalse("21F2" in leaving.sent)
    }

    @Test fun `one bad question keeps the whole batch in`() {
        val adapter = FakeAdapter()
        val session = ready(adapter)
        for (hexes in listOf(listOf("21F0", "04"), listOf("21F0", "ATZ"), listOf("21F0", "22010203040506"), emptyList(), List(5) { "21F$it" })) {
            assertThrows("$hexes", CommandRefused::class.java) { session.requestBehind750("2A", hexes) {} }
        }
        assertThrows(CommandRefused::class.java) { session.requestBehind750("C3", listOf("21F0", "22F190")) {} }
        assertEquals(listOf("ATCAF1"), adapter.sent)
    }

    @Test fun `behind 750, everything else is refused before a byte goes out`() {
        val adapter = FakeAdapter()
        val session = ready(adapter)
        for (subAddress in listOf("", "01", "04", "2a", "2B", "7E0", "2A\r04", "4", "C", "C3 ", "0xC3")) {
            assertThrows(CommandRefused::class.java) { session.requestBehind750(subAddress, "2101") }
        }
        assertThrows("fits, but the catalog doesn't have it", CommandRefused::class.java) { session.requestBehind750("C4", "21F0") }
        val odd = ElmSession(adapter.input, adapter.output, quick, subAddresses = setOf("04", "1F", "2B", "3A"))
        for (subAddress in listOf("04", "1F", "2B", "3A")) {
            assertThrows("in the catalog, but doesn't fit", CommandRefused::class.java) { odd.requestBehind750(subAddress, "21F0") }
        }
        for (hex in listOf("04", "3000", "3B01", "1101", "ATRV", "ATMA", "", "22010203040506", "21", "210102", "2201", "0104", "010C", "03", "0600", "07", "0902")) {
            for (subAddress in listOf("2A", "40", "C3")) {
                assertThrows("$subAddress $hex", CommandRefused::class.java) { session.requestBehind750(subAddress, hex) }
            }
        }
        assertThrows("three bytes are for 2A and 40", CommandRefused::class.java) { session.requestBehind750("C3", "22F190") }
        for (raw in listOf("ATCEA", "ATCEA2A", "ATCEA40", "ATCEAC3", "at cea 2a", "ATCEA01")) {
            assertThrows(CommandRefused::class.java) { session.send(raw) }
            assertThrows(CommandRefused::class.java) { session.request("7E0", raw) }
        }
        assertEquals(listOf("ATCAF1"), adapter.sent)
    }

    @Test fun `a filtered request listens to its own ECU, and takes the filter back`() {
        val adapter = FakeAdapter(mapOf("2129" to "7C803612958\r\r>"))
        val session = ready(adapter)
        assertEquals(listOf("7C803612958"), session.requestFiltered("7C0", "2129").lines)
        assertEquals(listOf("ATSH7C0", "ATCRA7C8", "2129", "ATAR"), adapter.sent.drop(1))
        assertThrows(CommandRefused::class.java) { session.requestFiltered("7C0", "3BA700") }
        assertEquals(5, adapter.sent.size)

        val stuck = ready(FakeAdapter(mapOf("ATAR" to "?\r\r>")))
        stuck.requestFiltered("7C0", "2129")
        assertTrue(stuck.isClosed)
    }

    @Test fun `behind 750, a failed setup is undone, and a failed restore ends the session`() {
        val refusing = FakeAdapter(mapOf("ATCEA2A" to "?\r\r>"))
        val session = ready(refusing)
        assertThrows(IOException::class.java) { session.requestBehind750("2A", "2101") }
        assertEquals(behind750 - "2101", refusing.sent.drop(1))
        assertFalse(session.isClosed)

        for (restore in listOf("ATCEA", "ATFCSM0", "ATAR", "ATSH7DF")) {
            val stuck = ready(FakeAdapter(mapOf(restore to "?\r\r>")))
            stuck.requestBehind750("2A", "2101")
            assertTrue(restore, stuck.isClosed)
        }
        val silent = ready(FakeAdapter(mapOf("2101" to null)))
        assertTrue(silent.requestBehind750("2A", "2101").timedOut)
        assertTrue(silent.isClosed)
    }

    @Test fun `no command slips in behind 750`() {
        val adapter = FakeAdapter()
        val session = ready(adapter)
        val started = CountDownLatch(1)
        adapter.onCommand = {
            if (it == "ATSH750") started.countDown()
            Thread.sleep(5)
        }
        val asking = thread { repeat(5) { session.requestBehind750("2A", "2101") } }
        started.await()
        val others = List(3) { thread { repeat(5) { session.request("7E0", "010D") } } }
        (others + asking).forEach { it.join() }
        val sent = adapter.sent.drop(1).joinToString(" ")
        assertEquals("", sent.replace(behind750.joinToString(" "), "").replace("ATSH7E0 010D", "").trim())
        assertEquals(5, adapter.sent.count { it == "ATCEA2A" })
    }

    @Test fun `no command slips in while listening`() {
        val adapter = listener("")
        val session = ready(adapter)
        val listening = CountDownLatch(1)
        adapter.onCommand = { if (it == "ATMA") listening.countDown() }
        val listener = thread { session.listen("620", 150) }
        listening.await()
        session.send("0100")
        listener.join()
        assertEquals(listOf("ATCAF1", "ATCSM1", "ATCRA620", "ATMA", "", "ATAR", "0100"), adapter.sent)
    }
}
