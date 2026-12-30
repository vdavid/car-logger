package com.veszelovszki.car.core

import com.veszelovszki.car.elm.HeardLine
import org.json.JSONObject
import com.veszelovszki.car.elm.Filter
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class CaptureLogTest {
    @get:Rule val folder = TemporaryFolder()
    private val file by lazy { File(folder.root, "captures.jsonl") }
    private val minute = 1_798_473_600_000
    private fun open() = CaptureLog(file) { error(it) }
    private fun heard(vararg frames: String) = frames.mapIndexed { i, text -> HeardLine(i * 10L, text, whole = true) }
    private fun CaptureLog.data() = tail(1_000).map { JSONObject(it).getString("data") }

    @Test fun `stores a frame only when its bytes changed, with the time it came`() {
        val log = open()
        log.heard(minute, heard("62000", "62000", "12700", "62020", "62020"))
        log.heard(minute + 24_000, heard("62020", "62000") + HeardLine(5, "62040", whole = false) + heard("STOPPED", "<RX ERROR"))
        assertEquals(
            listOf(
                """{"ts":$minute,"id":"620","data":"00"}""",
                """{"ts":${minute + 20},"id":"127","data":"00"}""",
                """{"ts":${minute + 30},"id":"620","data":"20"}""",
                """{"ts":${minute + 24_010},"id":"620","data":"00"}""",
            ),
            log.tail(10),
        )
    }

    @Test fun `a restart, even in the middle of a line, repeats nothing`() {
        open().run { heard(minute, heard("62000")); position = 0x130 }
        file.appendText("""{"ts":17984736""" + "\n")
        val log = open()
        log.heard(minute + 60_000, heard("62000", "62020"))
        assertEquals(0x130, log.position)
        assertEquals("""{"id":"620","stored":2,"distinct":2,"changedBytes":[0],"latest":"20"}""", log.summary().single())
    }

    @Test fun `a counter gets a few lines per listen and per minute`() {
        val log = open()
        repeat(20) { round -> log.heard(minute + round * 2_000, heard(*Array(30) { "127%04X".format(round * 100 + it) })) }
        assertEquals(12, log.data().size)
        assertEquals("three each time", listOf("0000", "0001", "0002", "0064"), log.data().take(4))
        log.heard(minute + 60_000, heard("127FFFF"))
        assertEquals(13, log.data().size)
    }

    @Test fun `the file keeps its size`() {
        val lines = JsonLog(file, maxBytes = 1_000)
        repeat(1_000) { lines.append(listOf("line $it")) }
        assert(folder.root.listFiles()!!.sumOf { it.length() } < 2_200)
        assertEquals((950..999).map { "line $it" }, lines.tail(50))
        var last = ""
        lines.forEach { last = it }
        assertEquals("line 999", last)
    }

    @Test fun `the sweep leaves out the answers to diagnostic questions, and starts over`() {
        val clock = FakeClock()
        val elm = FakeElm(clock, { _, _ -> null }, { listOf("6000000") })
        val session = com.veszelovszki.car.elm.ElmSession(elm.input, elm.output)
        val log = open()
        log.position = 0x7E0 // From an earlier version.
        val capture = Capture(log, clock, { true }, {}, listenMs = 5)
        repeat(4 * 112) { capture.listen(session) }
        val filters = elm.sent.map { it.second }.filter { it.matches(Regex("ATC[FM].*")) }.chunked(2).map { (id, mask) -> Filter(id.drop(4).toInt(16), mask.drop(4).toInt(16)) }
        assertEquals("no answers to questions, and everything else", (0 until 0x700).toList(), (0..0x7FF).filter { id -> filters.any { id in it } })
        assertEquals("the last group and then the first", listOf(true, true), filters.filterIndexed { i, _ -> i % 4 == 3 }.slice(107..108).zip(listOf(0x6F0, 0x000)) { filter, base -> filter == Filter.ofGroup(base, 16) })
        assertEquals(false, capture.isOff)
        session.close()
        elm.disconnect()
    }

    @Test fun `a crowded group is split until the adapter copes`() {
        val clock = FakeClock()
        val elm = FakeElm(clock, { _, _ -> null }, { List(40) { "600%04X".format(it) } + List(40) { "621%04X".format(it) } })
        val session = com.veszelovszki.car.elm.ElmSession(elm.input, elm.output)
        val log = open()
        val capture = Capture(log, clock, { true }, {}, listenMs = 5)
        repeat(12) { capture.listen(session) }
        fun name(filter: Filter) = "%03X/%03X".format(filter.id, filter.mask)
        fun sweep(base: Int) = name(Filter.ofGroup(base, 16)!!)
        val gear = name(Filter.ofGroup(0x127, 1)!!)
        assertEquals(
            listOf("600/7C0", gear, "600/7E0", sweep(0x000), "620/7E0", gear, "600/7E0", sweep(0x010), "620/7E0", gear, "600/7E0", sweep(0x020)).joinToString(" "),
            elm.sent.map { it.second }.filter { it.matches(Regex("ATC[FM].*")) }.chunked(2)
                .joinToString(" ") { (id, mask) -> id.drop(4) + "/" + mask.drop(4) },
        )
        assertEquals(0x30, log.position)
        assertEquals(false, capture.isOff)
        session.close()
        elm.disconnect()
    }
}
