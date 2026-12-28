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
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Answers each CR-terminated command from [script]. Unknown ones get `OK`, a null answer means silence. */
private class FakeAdapter(private val script: Map<String, String?> = emptyMap(), private val onSpace: String? = null) {
    val sent = CopyOnWriteArrayList<String>()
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
        override fun write(b: Int) {
            if (b == ' '.code) {
                sent += " "
                onSpace?.let(::push)
            } else if (b != '\r'.code) {
                command.append(b.toChar())
            } else {
                val line = command.toString().also { command.clear() }
                sent += line
                onCommand(line)
                val answer = if (line in script) script[line] else "OK\r\r>"
                answer?.let(::push)
            }
        }
    }
}

class ElmSessionTest {
    private val quick = ElmTimeouts(atMs = 300, obdMs = 300, resyncMs = 300)

    private fun session(adapter: FakeAdapter, events: MutableList<ElmEvent> = mutableListOf()) =
        ElmSession(adapter.input, adapter.output, quick) { synchronized(events) { events += it } }

    private fun ready(adapter: FakeAdapter) = session(adapter).also { it.send("ATCAF1") }

    @Test fun `initializes in order and identifies the adapter`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ATZ\r\r\rELM327 v1.5\r\r>", "ATE0" to "ATE0\rOK\r\r>"))
        assertEquals("ELM327 v1.5", session(adapter).initialize())
        assertEquals(listOf("ATZ", "ATE0", "ATL0", "ATS0", "ATH1", "ATCAF1", "ATSP0"), adapter.sent)
    }

    @Test fun `init fails when a setting isn't confirmed`() {
        val adapter = FakeAdapter(mapOf("ATZ" to "ELM327 v1.5\r>", "ATCAF1" to "?\r\r>"))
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
        val headers = listOf("7E0", "7E2", "7C0", "750")
        headers.map { header ->
            thread { repeat(10) { session.request(header, "21" + header.takeLast(2)) } }
        }.forEach { it.join() }

        val pairs = adapter.sent.drop(1).chunked(2)
        assertEquals(40, pairs.size)
        assertTrue(pairs.all { (header, hex) -> hex == "21" + header.takeLast(2) })
        assertFalse(overlap.get())
    }
}
