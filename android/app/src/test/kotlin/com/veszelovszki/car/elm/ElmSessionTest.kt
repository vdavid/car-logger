package com.veszelovszki.car.elm

import com.veszelovszki.car.core.Answer
import com.veszelovszki.car.core.Ask
import com.veszelovszki.car.core.Decoder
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
    /** The answer to anything with more than four. */
    private val many: String? = null,
    /** How long a line it takes. It answers `?` to a longer one. */
    private val room: Int = Int.MAX_VALUE,
) {
    /** Without the spaces ahead of it, as an ELM327 sees it. */
    val sent = CopyOnWriteArrayList<String>()
    val typed = CopyOnWriteArrayList<String>()
    private val bytes = LinkedBlockingQueue<Int>()
    private val command = StringBuilder()
    @Volatile var onCommand: (String) -> Unit = {}

    /** On top of [script], for a test that adds to it later. */
    val answers = java.util.concurrent.ConcurrentHashMap<String, String>()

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
                val answer = if (text.length > room) "?\r\r>" else if (many != null && text.startsWith("     ")) many else if (spaced != null && text != line) spaced else if (answers.containsKey(line)) answers[line] else if (line in script) script[line] else if (line == "ATI") "ELM327 v2.1\r\r>" else "OK\r\r>"
                answer?.let(::push)
            }
        }
    }
}

class ElmSessionTest {
    private val quick = ElmTimeouts(atMs = 300, obdMs = 300, resyncMs = 300, strayMs = 100)

    private fun session(adapter: FakeAdapter, events: MutableList<ElmEvent> = mutableListOf()) =
        ElmSession(adapter.input, adapter.output, quick, subAddresses = setOf("2A", "40", "C3")) { synchronized(events) { events += it } }

    private fun ready(adapter: FakeAdapter) = session(adapter).also { it.isParked = { true }; it.send("ATCAF1") }

    @Test fun `initializes in order and identifies the adapter`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ATZ\r\r\rELM327 v1.5\r\r>", "ATE0" to "ATE0\rOK\r\r>", "ATI" to "ELM327 v1.5\r\r>"))
        assertEquals("ELM327 v1.5", session(adapter).initialize())
        assertEquals(listOf("ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP6", "ATH1"), adapter.sent)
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
        val many = " ".repeat(12)
        assertEquals(listOf("${many}ATSH7E0", "${many}0100"), adapter.typed.takeLast(2))
        session.listen("620", 20)
        assertTrue("${adapter.typed}", "${many}ATMA" in adapter.typed && adapter.typed.dropWhile { it.isEmpty() || it[0] != ' ' }.all { it.isEmpty() || it.startsWith(many) })

        // Not twelve, but four, as always.
        val few = FakeAdapter(mapOf("ATZ" to reset), many = "?\r\r>")
        session(few).also { it.initialize() }.request("7E0", "0100")
        assertEquals(listOf("ATSH7E0", "    0100"), few.typed.takeLast(2))

        val picky = FakeAdapter(mapOf("ATZ" to reset), spaced = "?\r\r>")
        session(picky).also { it.initialize() }.request("7E0", "0100")
        assertEquals("0100", picky.typed.last())
    }

    @Test fun `an echo with the spaces in it goes away too`() {
        val adapter = FakeAdapter(mapOf("0100" to "    0100\r7E8064100BE3FA813\r\r>"))
        assertEquals(listOf("7E8064100BE3FA813"), ready(adapter).send("0100").lines)
    }

    @Test fun `a prompt that isn't after an empty line ends the answer only if silence follows`() {
        for (answer in listOf(
            "7E803410>D32\r\r>", ">7E803410D32\r\r>", "7E803410D32>\r\r>", "SEARCHING...>7E803410D32\r\r>", "SEARCHING...\r>7E803410D32\r\r>",
            // An adapter that never sends an empty line, or no line end at all.
            "7E803410D32\r>", "7E803410D32>",
        )) {
            val session = ready(FakeAdapter(mapOf("010D" to answer)))
            assertEquals(answer, listOf("7E803410D32"), session.send("010D").lines)
            assertFalse(session.isClosed)
        }
        val frames = listOf("7E8101449020131", "7E82131443447503030", "7E82252353542313233")
        val between = ready(FakeAdapter(mapOf("0902" to frames.joinToString("\r>", postfix = "\r\r>"))))
        assertEquals("a prompt between lines", frames, between.send("0902").lines)
        // While the adapter still searches, there's nothing to end.
        assertTrue(ready(FakeAdapter(mapOf("010D" to "SEARCHING...>"), onSpace = "STOPPED\r\r>")).send("010D").timedOut)
    }

    /** The rest of an answer comes later than any wait: before the next command, or in front of its reply. */
    private fun late(before: Boolean, answer: String, check: (ElmSession, FakeAdapter, List<ElmEvent>) -> Unit) {
        val rest = "7E821AA33445566778\r\r>"
        val adapter = FakeAdapter(mapOf("ATI" to "ELM327 v2.1\r\r>", "21F0" to answer, "010D" to "7E803410D32\r\r>"))
        val events = mutableListOf<ElmEvent>()
        val session = session(adapter, events)
        session.send("ATCAF1")
        session.request("7E0", "21F0")
        if (before) {
            adapter.push(rest)
            Thread.sleep(50)
        } else {
            var isNext = true
            adapter.onCommand = { if (isNext) adapter.push(rest); isNext = false }
        }
        check(session, adapter, events)
        assertFalse("$events", "AA" in events.joinToString())
    }

    @Test fun `a late line of an answer gets drained, and never passes for the next one`() {
        for (before in listOf(true, false)) for (answer in listOf("7E8100A61F0AA1122\r>", "7E8100A61F0AA1122\r\r>", "7E8100A61F0AA1122>")) {
            late(before, answer) { session, adapter, _ ->
                assertEquals("$before $answer", listOf("7EA0361F1BB"), run {
                    // The next one needs another header, so a setup is what the late line hits.
                    adapter.answers["21F1"] = "7EA0361F1BB\r\r>"
                    session.request("7E2", "21F1").lines
                })
                assertTrue("in step again", "ATAR" in adapter.sent)
                assertFalse(session.isClosed)
            }
        }
    }

    @Test fun `answers that lag one question behind get noticed, though the adapter is quiet between them`() {
        val adapter = FakeAdapter(mapOf("ATI" to "ELM327 v2.1\r\r>"))
        val session = ready(adapter)
        session.request("7E0", "0100")
        // Each command sets free only the answer to the one before.
        val lagging = ArrayDeque(listOf("7E821AA33445566778\r\r>", "7E804410C1AF8\r\r>"))
        for (command in listOf("010C", "010D", "0105")) adapter.answers[command] = ""
        adapter.onCommand = { if (it.startsWith("01")) lagging.removeFirstOrNull()?.let(adapter::push) }
        session.request("7E0", "010C")
        assertEquals("noticed at once", "ATAR", adapter.sent.last())
        adapter.answers["010D"] = "7E803410D32\r\r>"
        lagging.clear()
        assertEquals(listOf("7E803410D32"), session.request("7E0", "010D").lines)
    }

    @Test fun `a late personal line stays hidden, also in the reply to a request that isn't personal`() = late(before = false, "7E8100A61F0AA1122\r\r>") { session, _, _ ->
        session.use(Talk("only for another ECU", setsHeader = false))
        val reply = session.request("7E0", "010D")
        assertTrue(reply.isPersonal && reply.shownLines.none { "AA" in it })
        // The next clean ones show again.
        session.request("7E0", "010D")
        session.send("ATCAF1")
        assertEquals(listOf("7E803410D32"), session.request("7E0", "010D").shownLines)
    }

    @Test fun `only an answer from the car ends the caution after a personal request, and no OK or NO DATA`() {
        // 21F3 is a candidate that may be logged, 010D is everyday.
        for (first in listOf("NO DATA\r\r>", "7E8037F2178\r\r>")) for (next in listOf("010D", "21F3")) for (between in listOf("OK", "NO DATA")) {
            val adapter = FakeAdapter(mapOf("21F0" to first, "0100" to "NO DATA\r\r>", "010C" to "7E804410C1AF8\r\r>"))
            val events = mutableListOf<ElmEvent>()
            val session = ElmSession(adapter.input, adapter.output, quick, plain = setOf("7E0 21F3")) { synchronized(events) { events += it } }
            session.send("ATCAF1")
            session.request("7E0", "21F0")
            if (between == "OK") session.send("ATSH7E0") else session.request("7E0", "0100")
            adapter.answers[next] = "7E80561F0AABBCC\r\r>"
            val reply = session.request("7E0", next)
            assertTrue("$first $next $between", reply.isPersonal && reply.shownLines.none { "AA" in it })
            assertFalse("$events", "AA" in events.joinToString())
            session.request("7E0", "010C")
            adapter.answers[next] = if (next == "010D") "7E803410D32\r\r>" else "7E80361F301\r\r>"
            assertFalse("a real answer ends it", session.request("7E0", next).isPersonal)
        }
    }

    @Test fun `an adapter that never gets in step again ends the session, and the exception says nothing personal`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7E8100A61F0AA1122\r\r>"))
        val events = mutableListOf<ElmEvent>()
        val session = session(adapter, events)
        session.send("ATCAF1")
        session.request("7E0", "21F0")
        adapter.onCommand = { adapter.push("7E821AA33445566778\r\r>") }
        val e = assertThrows(IOException::class.java) { session.request("7E2", "21F1") }
        assertFalse("${e.message} $events", "AA" in "${e.message} $events")
        assertTrue(session.isClosed)
    }

    @Test fun `the first replies on a new connection may be the rest of a personal answer`() {
        for (answer in listOf("7E821AA33445566778\r\r>", "7E821AA33445566778\rELM327 v2.1\r\r>", "7E821AAELM327 v2.1\r\r>")) {
            val events = mutableListOf<ElmEvent>()
            val session = session(FakeAdapter(mapOf("ATZ" to answer, "ATI" to "ELM327 v2.1\r\r>")), events)
            val said = try { session.initialize() } catch (e: IOException) { "${e.message}" }
            assertFalse("$said $events", "AA" in "$said $events")
        }
    }

    @Test fun `a batch ends when the ECU asks for patience, since its answer may still come`() {
        for (wait in listOf("7582A037F2178\r\r>", "7582A037F217800\r\r>")) {
            val adapter = FakeAdapter(mapOf("21F0" to wait, "21F1" to "7582A0361F101\r\r>"))
            assertEquals(listOf("21F0"), batch(ready(adapter), "21F0", "21F1").map { it.command })
        }
        // With the real answer behind it, all is well.
        val adapter = FakeAdapter(mapOf("21F0" to "7582A037F2178\r7582A0361F001\r\r>", "21F1" to "7582A0361F101\r\r>"))
        assertEquals(listOf("21F0", "21F1"), batch(ready(adapter), "21F0", "21F1").map { it.command })
    }

    @Test fun `without spaces, only requests that stay harmless without their first characters go out`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"), spaced = "?\r\r>")
        val session = session(adapter).also { it.initialize() }
        assertFalse(session.takesSpaces)
        for (hex in listOf("010D", "010C", "0100", "03", "07", "2101")) assertTrue(hex, session.mayAsk(hex))
        // What's left after a loss: 04 and 14 clear codes, 11 resets, 08 runs tests, and so on.
        for (hex in listOf("0104", "0108", "2104", "0114", "0140", "2141", "2112", "0111", "0131", "22A104", "2214FF", "221110", "21C1", "2130", "213A", "0127", "2128")) {
            assertFalse(hex, session.mayAsk(hex))
            assertThrows(hex, CommandRefused::class.java) { session.request("7E0", hex) }
            assertThrows(hex, CommandRefused::class.java) { session.requestBehind750("40", hex) }
        }
        assertTrue(adapter.sent.none { it == "0104" })
        assertTrue(ready(FakeAdapter()).mayAsk("2141"))
    }

    @Test fun `an adapter that hangs on many spaces keeps its connection, and gets four from then on`() {
        val quirks = AdapterQuirks()
        repeat(2) { round ->
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"), many = "")
            val session = ElmSession(adapter.input, adapter.output, quick, quirks = quirks)
            assertEquals("ELM327 v1.5", session.initialize())
            assertTrue(session.takesSpaces && !session.isClosed)
            session.request("7E0", "2141")
            assertEquals(listOf("ATSH7E0", "    2141"), adapter.typed.takeLast(2))
            assertEquals("tried once", if (round == 0) 1 else 0, adapter.typed.count { it.startsWith("     ") })
            assertEquals(if (round == 0) 2 else 1, adapter.sent.count { it == "ATZ" })
        }
    }

    @Test fun `an adapter whose line has no room for many spaces and the longest setting gets four`() {
        for (room in 16..25) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"), room = room)
            val session = ElmSession(adapter.input, adapter.output, quick)
            session.initialize()
            session.request("7E0", "2141")
            assertEquals("room for $room", listOf("ATSH7E0", "    2141"), adapter.typed.takeLast(2))
        }
    }

    @Test fun `the ways to talk without spaces have none ahead of anything`() {
        for (talk in listOf(Talk("none", spaces = false), Talk("bare", spaces = false, isBare = true))) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"))
            val session = session(adapter).also { it.initialize() }
            session.use(talk)
            val before = adapter.typed.size
            session.request("7E0", "010D")
            assertEquals(listOf("ATSH7E0", "010D"), adapter.typed.drop(before))
        }
    }

    @Test fun `an adapter that hangs on the spaces gets none from the second time on`() {
        val quirks = AdapterQuirks()
        fun connect() = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"), spaced = "").let { it to ElmSession(it.input, it.output, quick, quirks = quirks) }
        repeat(2) { assertThrows(IOException::class.java) { connect().second.initialize() } }
        val (adapter, session) = connect()
        session.initialize()
        assertFalse(session.takesSpaces || session.isClosed)
        assertTrue(adapter.typed.none { it.startsWith(" ") })
    }

    @Test fun `a hang on the spaces is forgotten once they work`() {
        val quirks = AdapterQuirks()
        for (hangs in listOf(true, false, true, false)) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"), spaced = if (hangs) "" else null)
            val session = ElmSession(adapter.input, adapter.output, quick, quirks = quirks)
            if (hangs) assertThrows(IOException::class.java) { session.initialize() } else session.initialize()
            assertEquals(!hangs, session.takesSpaces && !session.isClosed)
        }
    }

    @Test fun `a question to the airbag computer that waited while the car set off doesn't go out`() {
        for (ask in listOf<(ElmSession) -> Any>({ it.request("780", "21F0") }, { it.requestFiltered("780", "21F0") }, { it.request("7DF", "21F0") })) {
            val adapter = FakeAdapter()
            val session = ready(adapter)
            var checks = 0
            session.isParked = { checks++ == 0 }
            assertThrows(CommandRefused::class.java) { ask(session) }
            assertFalse("${adapter.sent}", "21F0" in adapter.sent)
            if ("ATCRA788" in adapter.sent) assertEquals("the filter is gone", "ATAR", adapter.sent.last())
            assertFalse(session.isClosed)
        }
    }

    @Test fun `the airbag computer answers nobody unless the car is parked`() {
        val adapter = FakeAdapter()
        val session = session(adapter).also { it.send("ATCAF1") }
        val asks = listOf<() -> Any>(
            { session.request("780", "21F0") }, { session.requestFiltered("780", "21F0") }, { session.request(" 78 0", "21F0") },
            { session.request("7DF", "21F0") }, { session.request("7df", "22A0AA") }, { session.send("ATSH780") }, { session.send("21F0") },
        )
        for (ask in asks) assertThrows(CommandRefused::class.java) { ask() }
        assertEquals(listOf("ATCAF1"), adapter.sent)
        session.request("7DF", "0100")
        session.isParked = { true }
        asks.take(5).forEach { it() }
        assertThrows("the header would outlive the stop", CommandRefused::class.java) { session.send("ATSH780") }
    }

    @Test fun `what the catalog doesn't list as harmless is personal, however it's typed`() {
        val vin = "7E81014490201AABB\r\r>"
        val adapter = FakeAdapter(mapOf("0902" to vin, "21F0" to "7E80461F0AABB\r\r>", "22A0AA" to "7E80562F0AAAABB\r\r>"))
        val events = mutableListOf<ElmEvent>()
        val session = ElmSession(adapter.input, adapter.output, quick, plain = setOf("7E0 21F1", "7E0 0902", "7E2 21F0")) { synchronized(events) { events += it } }
        session.send("ATCAF1")
        session.isParked = { true }
        for (ask in listOf(
            { session.request("7E0", "0902") }, { session.request("7e0", "0902") }, { session.request("7DF", "0902") }, { session.request("7E0", "09 02") },
            { session.request("7e0", "21f0") }, { session.request("7DF", "21F0") }, { session.request("7E0", "22A0AA") }, { session.request("7DF", "22A0AA") },
        )) assertTrue(ask().isPersonal)
        assertFalse("AABB" in events.joinToString())
        adapter.answers["010D"] = "7E803410D32\r\r>"
        adapter.answers["21F0"] = "7EA0361F001\r\r>"
        session.request("7E0", "010D")
        assertFalse("listed", session.request("7e2", "21F0").isPersonal)
    }

    /** Holds the lock until [ask] has passed its first checks and waits for its turn, then lets [meanwhile] happen. */
    private fun waiting(session: ElmSession, ask: () -> Any, meanwhile: () -> Unit): Throwable? {
        var thrown: Throwable? = null
        val asking = session.exclusively {
            thread { thrown = runCatching { ask() }.exceptionOrNull() }.also {
                while (it.state != Thread.State.WAITING) Thread.sleep(1)
                meanwhile()
            }
        }
        asking.join()
        return thrown
    }

    @Test fun `what was fine with spaces doesn't go out without them after waiting for its turn`() {
        val bare = Talk("bare", spaces = false, isBare = true)
        val none = Talk("no spaces", spaces = false)
        for (talk in listOf(none, bare)) for ((name, ask) in listOf<Pair<String, (ElmSession) -> Any>>(
            "2141" to { it.request("7E2", "2141") }, "2141" to { it.requestFiltered("7E2", "2141") }, "2141" to { it.requestBehind750("40", "2141") },
            "2141" to { it.requestBehind750("40", listOf("2101", "2141")) {} },
        )) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>", "2101" to "7584036101AA\r\r>"))
            val session = ready(adapter)
            var before = 0
            val thrown = waiting(session, { ask(session) }) {
                session.use(talk)
                before = adapter.sent.size
            }
            assertTrue("${talk.name}: $thrown", thrown is CommandRefused)
            assertFalse("${talk.name}: ${adapter.sent}", name in adapter.sent)
            assertEquals("not even the setup", before, adapter.sent.size)
        }
        // These two are harmless without spaces, but version 0.2 set no filters.
        for (ask in listOf<(ElmSession) -> Any>({ it.requestFiltered("7C0", "2101") }, { it.requestBehind750("40", "2101") })) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r\r>"))
            val session = ready(adapter)
            assertTrue(waiting(session, { ask(session) }) { session.use(bare) } is CommandRefused)
            assertFalse("2101" in adapter.sent)
        }
    }

    @Test fun `only a command's own answer gets into the journal`() {
        val adapter = FakeAdapter(mapOf("010D" to "7E803410D32\r\r>", "0101" to "7E8064101AA07E1AA\r\r>"))
        val events = mutableListOf<ElmEvent>()
        val session = ElmSession(adapter.input, adapter.output, quick, plain = setOf("7E0 21F1", "7E0 21F3")) { synchronized(events) { events += it } }
        session.send("ATCAF1")
        session.request("7E0", "21F0")
        session.request("7E0", "010D") // From here on, all looks well.
        for (late in listOf(
            "7E80661F0CCDDEE00", "7E80661F0CCDDEE00\r7E8036101AA", "7E8036101AA\r7E821CCDDEEFF001122", "7E8 CCDD", "CCDDEE", "7E8036101AA\r7E80661F0CCDDEE00", "7EA036101CC",
        )) {
            events.clear()
            adapter.answers["21F1"] = late.replace("6101AA", "61F1AA") + "\r\r>"
            val reply = session.request("7E0", "21F1")
            assertFalse("$late: $events", "CC" in events.joinToString())
            assertFalse("$late: ${reply.shownLines}", reply.shownLines.any { "CC" in it })
        }
        // A setting's reply too.
        events.clear()
        adapter.answers["ATSH7E2"] = "7E80661F0CCDDEE00\rOK\r\r>"
        runCatching { session.request("7E2", "0100") }
        assertFalse("$events", "CC" in events.joinToString())
        // A whole long answer is all its own.
        events.clear()
        adapter.answers["21F3"] = "7E81009 61F3AABBCCDD\r7E821EEFF1100000000\r\r>".replace(" ", "")
        session.request("7E0", "21F3")
        assertTrue("$events", "7E8100961F3AABBCCDD, 7E821EEFF1100000000" in events.joinToString())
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
            adapter.input, adapter.output, quick, setOf("2A"), plain = setOf("7E2 21F2"),
        ) { synchronized(events) { events += it } }
        session.send("ATCAF1")
        val replies = listOf(
            session.request("7E0", "21F0"), session.requestFiltered("7E0", "21F0"), session.requestBehind750("2A", "21F1"),
            session.request("7E0", "21F3"),
        )
        assertTrue(replies.all { it.isPersonal && it.lines.first().contains("AA") && it.shownLines.none { line -> "AA" in line } })
        assertFalse("AA" in events.joinToString())
        assertTrue(ElmReply.HIDDEN in events.joinToString())
        assertEquals("a refusal says nothing", listOf("7E8037F2112"), session.request("7E0", "21F2").shownLines)
        adapter.answers["010D"] = "7E803410D32\r\r>"
        adapter.answers["21F2"] = "7EA037F2112\r\r>"
        session.request("7E0", "010D")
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
        val session = ready(adapter).also { it.use(Talk("only for another ECU", setsHeader = false)) }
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
        val adapter = listener("4C40102\r")
        val session = session(adapter)
        assertEquals(listOf("4C40102", "STOPPED"), session.listen(0x4C0, 0x7F0, 50).lines.map { it.text })
        assertEquals(listOf("ATCSM1", "ATCF4C0", "ATCM7F0", "ATMA", "", "ATCRA", "ATAR"), adapter.sent)
        for ((id, mask) in listOf(-1 to 0, 0x800 to 0x7F0, 0 to 0x800, 0x040 to 0x7F0, 0x600 to 0x300)) {
            assertThrows(CommandRefused::class.java) { session.listen(id, mask, 50) }
        }
    }

    @Test fun `an ID that reads as a service when cut gets a wider filter, and only its own frames come back`() {
        val adapter = listener("1270102\r0070304\r")
        assertEquals(listOf("1270102", "STOPPED"), session(adapter).listen("127", 50).lines.map { it.text })
        assertTrue("${adapter.sent}", adapter.sent.none { "127" in it } && adapter.sent.count { it.startsWith("ATC") } == 4 + 0)
        val refusing = FakeAdapter()
        for (id in listOf("704", "711", "72E", "7FFF")) assertThrows(CommandRefused::class.java) { session(refusing).listen(id, 50) }
        assertEquals(emptyList<String>(), refusing.sent)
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
        "ATSH750", "ATCRA758", "ATFCSH750", "ATFCSD2A300000", "ATFCSM1", "ATTA2A", "ATCEA2A", "2101", "ATCEA", "ATTAF1", "ATFCSM0", "ATAR", "ATSH7DF",
    )

    /** The first one on a connection finds out whether the adapter knows `ATTA`. */
    private val probe = listOf("ATTAF1")

    @Test fun `asks behind 750, and leaves nothing of it`() {
        val adapter = FakeAdapter(mapOf("2101" to "7582A0661010203\r\r>"))
        val session = ready(adapter)
        assertEquals(listOf("7582A0661010203"), session.requestBehind750("2A", "2101").lines)
        assertEquals(probe + behind750, adapter.sent.drop(1))
        session.requestBehind750("40", "2101")
        assertTrue("ATCEA40" in adapter.sent && "ATFCSD40300000" in adapter.sent)
        val before = adapter.sent.size
        session.requestBehind750("C3", "21F0")
        assertEquals(behind750.map { it.replace("2A", "C3").replace("2101", "21F0") }, adapter.sent.drop(before))
        session.requestBehind750("40", "22A0AA")
        assertFalse(session.isClosed)
    }

    private fun batch(session: ElmSession, vararg hexes: String) =
        mutableListOf<ElmReply>().also { replies -> session.requestBehind750("2A", hexes.toList()) { replies += it } }

    private fun around(vararg hexes: String) = behind750.takeWhile { it != "2101" } + hexes + behind750.dropWhile { it != "2101" }.drop(1)

    @Test fun `several questions behind 750 share one setup`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to "7582A037F2112\r\r>", "21F2" to "7582A0361F202\r\r>"))
        val session = ready(adapter)
        assertEquals(listOf("21F0", "21F1", "21F2"), batch(session, "21F0", "21F1", "21F2").map { it.command })
        assertEquals(probe + around("21F0", "21F1", "21F2"), adapter.sent.drop(1))
        assertFalse(session.isClosed)
    }

    @Test fun `going on to another sub-address changes only what differs, and takes the old one back first`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to "758400361F101\r\r>", "21F2" to "758C30361F201\r\r>"))
        val session = ready(adapter)
        val replies = mutableListOf<ElmReply>()
        session.requestBehind750(listOf("2A" to "21F0", "40" to "21F1", "C3" to "21F2")) { replies += it }
        assertEquals(listOf("21F0", "21F1", "21F2"), replies.map { it.command })
        fun to(subAddress: String, hex: String) = listOf("ATCEA", "ATFCSD${subAddress}300000", "ATTA$subAddress", "ATCEA$subAddress", hex)
        assertEquals(probe + around("21F0", *(to("40", "21F1") + to("C3", "21F2")).toTypedArray()), adapter.sent.drop(1))
        assertFalse(session.isClosed)
    }

    @Test fun `silence from one sub-address keeps the next one from being asked, and a setting that fails takes everything back`() {
        val silent = FakeAdapter(mapOf("21F0" to "NO DATA\r\r>"))
        ready(silent).requestBehind750(listOf("2A" to "21F0", "40" to "21F1")) {}
        assertFalse("ATCEA40" in silent.sent || "21F1" in silent.sent)
        val odd = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "ATCEA40" to "?\r\r>"))
        val session = ready(odd)
        assertThrows(IOException::class.java) { session.requestBehind750(listOf("2A" to "21F0", "40" to "21F1")) {} }
        assertFalse("21F1" in odd.sent)
        assertEquals(listOf("ATCEA", "ATTAF1", "ATFCSM0", "ATAR", "ATSH7DF"), odd.sent.takeLast(5))
        assertThrows("not in the catalog", CommandRefused::class.java) { session.requestBehind750(listOf("2A" to "21F0", "C4" to "21F1")) {} }
    }

    @Test fun `several questions behind one filter share it, by the same rules`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7B80361F001\r\r>", "21F1" to "7B8037F2112\r\r>", "21F2" to "NO DATA\r\r>"))
        val session = ready(adapter)
        val replies = mutableListOf<ElmReply>()
        session.requestFiltered("7B0", listOf("21F0", "21F1", "21F2", "21F3")) { replies += it }
        assertEquals(listOf("21F0", "21F1", "21F2"), replies.map { it.command })
        assertEquals(listOf("ATSH7B0", "ATCRA7B8", "21F0", "21F1", "21F2", "ATAR"), adapter.sent.drop(1))
        assertThrows(CommandRefused::class.java) { session.requestFiltered("7B0", listOf("21F0", "04")) {} }
        session.isParked = { false }
        assertThrows("the airbags, and nobody knows that the car stands", CommandRefused::class.java) { session.requestFiltered("780", listOf("2101", "2104")) {} }
        assertFalse("04" in adapter.sent || "2101" in adapter.sent)
    }

    /** Nobody knows any more what was asked, so of the next crowd only the last one counts. After that, everything's known again. */
    @Test fun `whatever makes it forget its questions, a late answer never goes to another one`() {
        val forgets = mapOf<String, (ElmSession, FakeAdapter) -> Unit>(
            "a new connection" to { _, _ -> },
            "a reset" to { it, _ -> it.send("ATZ"); it.send("ATCAF1") },
            "a new start" to { it, _ -> it.initialize() },
            "a hang" to { it, adapter -> adapter.answers["010C"] = "7E8"; it.request("7E0", "010C"); adapter.answers["010C"] = "NO DATA\r\r>" },
            "no connection" to { it, adapter -> adapter.answers["010C"] = "UNABLE TO CONNECT\r\r>"; it.request("7E0", "010C") },
            "an error" to { it, adapter -> adapter.answers["010C"] = "CAN ERROR\r\r>"; it.request("7E0", "010C") },
            "getting in step" to { it, adapter -> adapter.push("7EA03415B70\r\r>"); Thread.sleep(50); it.request("7E0", "010C") },
        )
        for ((what, forget) in forgets) {
            val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v2.1\r\r>", "010C" to "NO DATA\r\r>"), onSpace = "STOPPED\r\r>")
            val session = ready(adapter)
            if (what != "a new connection") {
                adapter.answers["010D"] = "7E803410D10\r\r>"
                session.request("7E0", "010D")
                adapter.answers["010D"] = "NO DATA\r\r>"
                session.request("7E0", "010D")
            }
            forget(session, adapter)
            adapter.answers["010D"] = "NO DATA\r\r>"
            session.request("7E0", "010D")
            adapter.answers["010D"] = "7E803410D56\r7E803410D5D\r\r>"
            assertEquals(what, listOf("7E803410D5D"), session.request("7E0", "010D").lines)
            assertEquals(what, emptyList<LateAnswer>(), session.takeLate())
            adapter.answers["010D"] = "NO DATA\r\r>"
            session.request("7E0", "010D")
            adapter.answers["010D"] = "7E803410D57\r7E803410D5E\r\r>"
            session.request("7E0", "010D")
            assertEquals(what, listOf(listOf("7E803410D57")), session.takeLate().map { it.lines })
        }
    }

    /** The adapter starts again by itself, right after its reply. That undoes every setting. */
    private val restart = "\r\rELM327 v2.1\r\r>"

    @Test fun `when the adapter restarts within a batch, nothing more goes out`() {
        val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>$restart"))
        val session = ready(adapter)
        assertEquals(listOf("21F0"), batch(session, "21F0", "21F1").map { it.command })
        assertFalse("21F1" in adapter.sent)
        assertEquals(listOf("ATAR", "ATSH7DF"), adapter.sent.takeLast(2))

        val filtered = FakeAdapter(mapOf("21F0" to "7B80361F001\r\r>$restart"))
        val replies = mutableListOf<ElmReply>()
        ready(filtered).requestFiltered("7B0", listOf("21F0", "21F1")) { replies += it }
        assertEquals(1, replies.size)
        assertFalse("${filtered.sent}", "21F1" in filtered.sent)
    }

    @Test fun `getting in step again within a batch ends it, since that takes the filter off`() {
        // Someone else's answer ahead of the right one.
        val adapter = FakeAdapter(mapOf("21F0" to "7E80341055A\r7B80361F001\r\r>"))
        ready(adapter).requestFiltered("7B0", listOf("21F0", "21F1")) {}
        assertFalse("${adapter.sent}", "21F1" in adapter.sent)
    }

    @Test fun `a question whose setup got lost gets it again, or doesn't go out`() {
        val asks = listOf<Triple<String, List<String>, (ElmSession) -> Unit>>(
            Triple("ATSH7E2", listOf("ATSH7E2", "21F0")) { it.request("7E2", "21F0") },
            Triple("ATCRA7B8", listOf("ATSH7B0", "ATCRA7B8", "21F0")) { it.requestFiltered("7B0", "21F0") },
            Triple("ATCEA2A", behind750.takeWhile { it != "2101" } + "21F0") { it.requestBehind750("2A", "21F0") },
        )
        for ((last, whole, ask) in asks) {
            val once = FakeAdapter(mapOf("21F0" to "NO DATA\r\r>"))
            var restarts = 1
            once.onCommand = { if (it == last && restarts-- > 0) once.answers[last] = "OK\r\r>$restart" else once.answers.remove(last) }
            ask(ready(once))
            assertEquals(last, 1, once.sent.count { it == "21F0" })
            assertEquals(last, whole, once.sent.take(once.sent.indexOf("21F0") + 1).takeLast(whole.size))

            val always = FakeAdapter(mapOf(last to "OK\r\r>$restart"))
            val session = ready(always)
            assertThrows(last, IOException::class.java) { ask(session) }
            assertFalse(last, "21F0" in always.sent)
        }
    }

    @Test fun `only an answer from the right ECU lets the next question of a batch out`() {
        for (answer in listOf("NO DATA\r\r>", "?\r\r>", "758400361F001\r\r>", "7E80361F001\r\r>", "ELM327 v2.1\r\r>", null)) {
            val adapter = FakeAdapter(mapOf("21F0" to "7582A0361F001\r\r>", "21F1" to answer), onSpace = "STOPPED\r\r>")
            val session = ready(adapter)
            assertEquals("$answer", listOf("21F0", "21F1"), batch(session, "21F0", "21F1", "21F2").map { it.command })
            // Getting in step again takes an `ATAR` more.
            assertEquals("$answer", probe + around("21F0", "21F1").filter { it != "ATAR" }, adapter.sent.drop(1).filter { it != " " && it != "ATAR" })
            assertEquals("the filter is gone", listOf("ATAR", "ATSH7DF"), adapter.sent.takeLast(2))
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
        for (hexes in listOf(listOf("21F0", "04"), listOf("21F0", "ATZ"), listOf("21F0", "22010203040506"), emptyList(), List(9) { "21F$it" })) {
            assertThrows("$hexes", CommandRefused::class.java) { session.requestBehind750("2A", hexes) {} }
        }
        assertThrows(CommandRefused::class.java) { session.requestBehind750("C3", listOf("21F0", "22A190")) {} }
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
        assertThrows("three bytes are for 2A and 40", CommandRefused::class.java) { session.requestBehind750("C3", "22A190") }
        for (raw in listOf("ATTAF1", "ATTA2A", "ATTA40", "at ta f1", "ATTA04", "ATCEA", "ATCEA2A", "ATCEA40", "ATCEAC3", "at cea 2a", "ATCEA01")) {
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
        assertEquals(probe + (behind750 - "2101"), refusing.sent.drop(1))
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

    @Test fun `an adapter that doesn't know the tester address is asked as before, and keeps its session`() {
        val adapter = FakeAdapter(mapOf("ATTAF1" to "?\r\r>", "2101" to "7582A0661010203\r\r>", "ATZ" to "ELM327 v1.3\r\r>"))
        val session = ready(adapter)
        val without = behind750.filterNot { it.startsWith("ATTA") }
        repeat(2) { assertEquals(listOf("7582A0661010203"), session.requestBehind750("2A", "2101").lines) }
        assertEquals("tried once", probe + without + without, adapter.sent.drop(1))
        assertFalse(session.isClosed)
        // After a reset nobody knows.
        session.initialize()
        val before = adapter.sent.size
        session.requestBehind750("2A", "2101")
        assertEquals(probe + without, adapter.sent.drop(before))
    }

    @Test fun `a tester address that can't be taken back ends the session, and an odd or missing answer to the first try sets none`() {
        var tries = 0
        val stuck = FakeAdapter()
        stuck.onCommand = { if (it == "ATTAF1" && ++tries == 2) stuck.answers["ATTAF1"] = "?\r\r>" }
        val session = ready(stuck)
        session.requestBehind750("2A", "2101")
        assertTrue(session.isClosed)

        val odd = FakeAdapter(mapOf("ATTAF1" to "ELM327 v2.1\r\r>"))
        assertThrows(IOException::class.java) { ready(odd).requestBehind750("2A", "2101") }
        assertEquals(probe, odd.sent.drop(1).distinct())

        val silent = FakeAdapter(mapOf("ATTAF1" to null), onSpace = "STOPPED\r\r>")
        val going = ready(silent)
        going.requestBehind750("2A", "2101")
        assertFalse(going.isClosed || "ATTA2A" in silent.sent)
    }

    @Test fun `an answer from another sub-address is nobody's`() {
        for (answer in listOf("758400661010203\r\r>", "758F10661010203\r\r>", "7580661010203\r\r>", "758400661010203\r758C30661010203\r\r>")) {
            val session = ready(FakeAdapter(mapOf("2101" to answer)))
            val reply = session.requestBehind750("2A", "2101")
            val decoded = Decoder.answer(Ask.Query("750", "2101", "2A"), reply.lines)
            assertFalse("$answer: $decoded", decoded is Answer.Data || decoded is Answer.Refused)
            assertFalse(session.isClosed)
        }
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
        val sent = adapter.sent.drop(1).joinToString(" ").replaceFirst("ATTAF1 ATSH750", "ATSH750")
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
