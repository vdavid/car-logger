package com.veszelovszki.car.core

import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.ElmTimeouts
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import kotlin.random.Random

/** With an adapter that takes 350 ms for an answer. All requests behind 750 here are made up. */
@RunWith(RobolectricTestRunner::class)
class DiscoveryTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val hidden = """{ "version": 1, "requests": [ ${
        (1..9).joinToString { """{ "header": "750", "sub_address": "40", "command": "21F$it", "tier": "once", "status": "candidate", "source": "made up", "signals": [{ "key": "made_up_$it", "name": "Made up $it", "raw": true }] }""" }
    } ] }"""
    private var catalog = Catalog.parse(File("../../catalog/signals.json").readText(), hidden)
    private var list: String? = """{ "version": 1, "items": { "door": ["750/40 21F1"], "lamps": ["750/40 21F1", "750/40 21F2", "750/40 21F3", "750/40 21F4", "7C0 2112", "7C4 2129"], "belt": ["780 2104"], "nobody": ["750/40 21F9"] },
        "search": { "default": ["750/40"] } }"""
    private val log = mutableListOf<String>()
    private val lines = mutableListOf<String>()
    private var dones = 0
    private var speed = 0
    private var isOpen = false
    private var isGone = false
    private var setups: (String) -> String? = { null }
    private var screen = emptyMap<String, Long>()

    /** Only it stays silent. */
    private val mute = "750/40 21F9"
    private lateinit var discovery: Discovery
    private lateinit var elm: FakeElm
    private lateinit var store: Store
    private var stored = emptyList<Sample>()

    private fun car(ecu: String, command: String): String? = when {
        isGone || "$ecu $command" == mute -> null
        command == "010D" -> "410D%02X".format(speed)
        "$ecu $command" == "750/40 21F1" -> if (isOpen) "61F110000000" else "61F100000000"
        // A number that goes up and down by itself.
        command == "2129" -> "6129%02X".format(0x40 + clock.mono() / 700 % 3)
        else -> "%02X".format(command.take(2).toInt(16) + 0x40) + command.drop(2) + "01020304"
    }

    private object Slow : DavidsAdapter(Random(1)) {
        override fun isFalseNoData() = false
        override fun answerMs() = 350L
        override fun settingMs() = 17L
        override fun promptsTwice() = false
    }

    /** [look] runs before each question. */
    private fun drive(seconds: Long, look: () -> Unit) {
        startedAt = clock.mono()
        lines.clear()
        val end = clock.mono() + seconds * 1_000
        elm = FakeElm(clock, ::car, setups = { setups(it) }, davids = Slow)
        val session = ElmSession(elm.input, elm.output, ElmTimeouts(atMs = 1_000, obdMs = 150, resyncMs = 1_000, strayMs = 100), catalog.subAddresses, catalog.plain, sleep = clock::sleep)
        store = Store.open(File(folder.root, "samples.db")) { log += it }
        val plan = DiscoveryPlan.parse(list, catalog)
        discovery = Discovery(plan, clock, save = { lines += it }, upload = store::note, onStepDone = { dones++ })
        val events = object : PollerEvents {
            override fun live(isLive: Boolean) {}
            override fun answered(ts: Long) = store.answered(ts)
            override fun readings(ts: Long, tier: Tier, readings: List<Reading>) { store.record(ts, readings) }
            override fun log(line: String) { log += line }
        }
        try {
            session.initialize()
            Poller(session, catalog, clock, events, showing = { screen }, discovery = discovery).run({ look(); clock.mono() >= end }, { true })
        } finally {
            session.close()
            elm.disconnect()
            stored = store.unconfirmed(100_000)
            store.close()
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun item() = discovery.state()["item"] as Map<String, Any>?
    private fun phase() = item()?.get("phase")
    private var startedAt = 0L

    /** Since the car began to stand there. */
    private fun stood() = clock.mono() - startedAt

    /** Plays David: starts after a while, and taps whenever it's ready. He acts [actsAfter] the tap. */
    private fun go(id: String, steps: Int = 2, isWide: Boolean = false, actsAfter: Long = 1_800, act: (Int) -> Unit = {}): () -> Unit {
        var step = -1
        var tappedAt: Long? = null
        return {
            val tapped = tappedAt
            if (step == -1 && stood() >= 65_000) {
                discovery.start()
                discovery.choose(id, "", steps, 3_000, isWide)
                step = 0
            } else if (phase() == "ready" && tapped == null) {
                discovery.now()
                tappedAt = clock.mono()
            } else if (tapped != null && clock.mono() - tapped >= actsAfter) {
                act(step++)
                tappedAt = null
            }
        }
    }

    /** Ms until the item was ready, and from each tap to done. */
    private fun times(): List<Long> {
        val at = lines.map(::JSONObject).filter { it.getString("kind") == "mark" }.map { it.getString("phase") to it.getLong("ts") }
        fun all(phase: String) = at.filter { it.first == phase }.map { it.second }
        return listOf(all("ready").first() - all("chosen").first()) + all("tap").zip(all("done")) { tap, done -> done - tap }
    }

    private fun marks() = lines.map(::JSONObject).filter { it.getString("kind") == "mark" }.map { it.getString("phase") }
    private fun results() = lines.map(::JSONObject).filter { it.getString("kind") == "result" }
    private fun samples(key: String) = stored.filter { it.key == key }

    @Test fun aDoorShowsWhatChangedAndChangesBack() {
        val go = go("door") { isOpen = it == 0 }
        drive(90) { go() }
        assertEquals(listOf("start", "chosen", "ready", "tap", "done", "tap", "done", "finished"), marks())
        assertEquals(2, dones)
        val changes = results().map { it.getJSONArray("changes").getJSONObject(0) }
        assertEquals(listOf("00>10", "10>00"), changes.map { "${it["from"]}>${it["to"]}" })
        assertEquals("changed", (discovery.state()["ticks"] as Map<*, *>)["door"])
        val answers = results().first().getJSONObject("answers").getJSONObject("750/40 21F1")
        assertEquals("00000000", answers["before"])
        assertEquals("10000000", answers["after"])
        println("Door: ready after ${times()[0]} ms, then ${times().drop(1)} ms from the tap to done")
        assertTrue(times().drop(1).all { it <= 6_000 })
    }

    @Test fun whileItsOnOnlyTheItemAndTheSpeedGetAsked() {
        val go = go("lamps")
        var from = 0
        var to = 0
        drive(100) {
            if (marks().isEmpty()) from = elm.asked.size
            to = elm.asked.size
            go()
        }
        val asked = elm.asked.toList().take(to).drop(from).filter { "AT" !in it }.toSet()
        assertEquals(setOf("7E0 010D", "750/40 21F1", "750/40 21F2", "750/40 21F3", "750/40 21F4", "7C0 2112", "7C4 2129"), asked)
        println("Six requests: ready after ${times()[0]} ms, then ${times().drop(1)} ms from the tap to done")
        // A number that wanders by itself doesn't count forever, but nothing else changed.
        assertTrue(results().flatMap { r -> List(r.getJSONArray("changes").length()) { r.getJSONArray("changes").getJSONObject(it).getString("request") } }.all { it == "7C4 2129" })
    }

    @Test fun aStepIsOverOnlyAfterAnswersFromAfterTheAction() {
        // As late as he may be.
        val go = go("lamps", actsAfter = 1_950) { isOpen = it == 0 }
        drive(100) { go() }
        assertEquals(2, results().count { "21F1" in it.getJSONArray("changes").toString() })
    }

    @Test fun movingPausesItAndBringsNormalPollingBack() {
        var started = 0
        drive(100) {
            val at = stood()
            speed = if (at in 75_000..85_000) 12 else 0
            if (at >= 65_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("door", "", 2, 3_000, false)
            }
            if (at in 79_000..85_000) {
                assertEquals(true, discovery.state()["paused"])
                if (started == 0) started = elm.asked.size
            }
            if (at in 85_000..85_500) assertTrue(elm.asked.drop(started).toSet().toString(), elm.asked.drop(started).any { it == "7E0 010C" })
        }
        assertEquals(listOf("start", "chosen", "ready", "paused", "resumed", "ready"), marks())
        assertNull(discovery.state()["paused"])
    }

    @Test fun aTapWhileMovingDoesNothing() {
        speed = 30
        drive(70) {
            if (stood() >= 30_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("door", "", 2, 3_000, false)
            }
            discovery.takeIf { it.isOn }?.now()
        }
        assertFalse("tap" in marks())
        assertFalse("ready" in marks())
    }

    @Test fun leavingBringsNormalPollingBack() {
        var left = 0
        drive(100) {
            if (stood() >= 65_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("door", "", 2, 3_000, false)
            }
            if (stood() >= 75_000 && discovery.isOn) {
                discovery.leave()
                left = elm.asked.size
            }
        }
        assertTrue(elm.asked.drop(left).filter { "AT" !in it }.toSet().size > 10)
        assertEquals("left", discovery.state()["ended"])
    }

    /** With a screen that wants a lot, and others behind 750 that are due and would share the setup. */
    @Test fun theOpenScreenAndSharedSetupsDontGetIn() {
        screen = mapOf("rpm" to 1_000L, "hv_current_a" to 1_000L, "coolant_c" to 2_000L, "tire_pressures_raw" to 2_000L)
        val go = go("door") { isOpen = it == 0 }
        var from = 0
        var to = 0
        var after = 0
        drive(130) {
            if (marks().isEmpty()) from = elm.asked.size
            if (discovery.isOn) to = elm.asked.size
            go()
            if (stood() >= 90_000 && discovery.isOn) discovery.leave()
            if (stood() < 95_000) after = elm.asked.size
        }
        fun questions(names: List<String>) = names.filter { "AT" !in it }.toSet()
        // The speed may bring the rpm along in the same question.
        assertEquals(setOf("750/40 21F1"), questions(elm.asked.subList(from, to)).filterNot { it.startsWith("7E0 010D") }.toSet())
        assertTrue(questions(elm.asked.drop(after)).containsAll(setOf("7E2 218A", "7E0 0105")))
    }

    /** Ten minutes of it, and then the same questions go out as if it had never been on, the untried and rare ones too. */
    @Test fun normalPollingComesBackWithAllItsShares() {
        fun questionsAfter(isUsed: Boolean): Map<Boolean, Int> {
            File(folder.root, "samples.db").delete()
            var from = 0
            drive(900) {
                if (isUsed && stood() >= 65_000 && marks().isEmpty()) {
                    discovery.start()
                    discovery.choose("mirrors", "", 2, 3_000, true)
                }
                if (stood() >= 665_000 && discovery.isOn) discovery.leave()
                if (stood() < 670_000) from = elm.asked.size
            }
            val byName = catalog.requests.associateBy { "$it" }
            return elm.asked.drop(from).mapNotNull(byName::get).groupingBy { it.isCandidate }.eachCount()
        }
        val usual = questionsAfter(isUsed = false)
        val back = questionsAfter(isUsed = true)
        println("In the next 230 s, candidates and others: $back, without the mode $usual")
        for (isCandidate in listOf(true, false)) assertTrue("$back, usually $usual", back.getValue(isCandidate) >= usual.getValue(isCandidate) * 0.8)
    }

    @Test fun twentyMinutesWithoutATapEndIt() {
        drive(1_300) {
            if (stood() >= 10_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("door", "", 2, 3_000, false)
            }
        }
        assertEquals("idle", discovery.state()["ended"])
        assertEquals(listOf("start", "chosen", "ready", "end"), marks())
    }

    @Test fun aLostCarEndsIt() {
        drive(60) {
            if (stood() >= 10_000 && marks().isEmpty()) discovery.start()
            isGone = stood() >= 20_000
        }
        assertFalse(discovery.isOn)
        assertEquals("lost", discovery.state()["ended"])
    }

    @Test fun eachAnswerHasTheTimeWhenItCame() {
        val go = go("lamps") { isOpen = it == 0 }
        drive(100) { go() }
        val answers = lines.map(::JSONObject).filter { it.getString("kind") == "answer" }
        for (answer in answers) assertTrue("$answer", answer.getLong("ts") - answer.optLong("asked") in 350..700)
        assertEquals(answers.size, answers.map { it.getLong("ts") }.toSet().size)
        assertEquals(answers.map { it.getLong("ts") }, samples(Discovery.ANSWER_KEY).map { it.ts })
    }

    /** The adapter restarts after the first answer of a batch, so the others never get asked. That's no silence of theirs, and no reason to go on without them. */
    @Test fun aStepWaitsForWhatALostSetupKeptBack() {
        var restarts = 0
        setups = { command ->
            if (command == "21F1" && phase() == "timing" && restarts < 5) {
                restarts++
                "758400661F110000000" + "\r\r>\r\rELM327 v2.1"
            } else null
        }
        val go = go("lamps", steps = 1)
        drive(130) { go() }
        assertEquals(5, restarts)
        assertEquals("finished", marks().last())
        assertEquals(0, results().single().getInt("unanswered"))
        val answers = results().single().getJSONObject("answers")
        for (i in 1..4) assertTrue(answers.getJSONObject("750/40 21F$i").getJSONArray("during").length() >= 2)
        assertTrue("${times()}", times()[1] > 7_000)
    }

    @Test fun aRequestWithoutAnAnswerIsLeftOut() {
        drive(90) {
            if (stood() >= 65_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("nobody", "", 2, 3_000, false)
            }
        }
        assertEquals("silent", phase())
    }

    @Test fun theAirbagComputerWaitsForAMinuteOfStanding() {
        var ready = 0L
        drive(100) {
            if (stood() >= 20_000 && marks().isEmpty()) {
                discovery.start()
                discovery.choose("belt", "", 2, 3_000, false)
            }
            if (stood() in 30_000..50_000) assertEquals(true, item()?.get("needsParking"))
            if (phase() == "ready" && ready == 0L) ready = stood()
        }
        assertTrue("$ready", ready in 55_000..75_000)
    }

    @Test fun anUnknownItemGetsTheWideSearch() {
        val go = go("mirrors") { isOpen = it == 0 }
        drive(140) { go() }
        assertEquals(1, results().first().getInt("changed"))
        assertEquals("7", "${8 - results().first().getInt("unanswered")}")
        println("Wide search over nine: ready after ${times()[0]} ms, then ${times().drop(1)} ms")
    }

    @Test fun everythingIsKeptOnThePhoneAndGoesToTheServer() {
        val go = go("door") { isOpen = it == 0 }
        drive(90) {
            go()
            if (phase() == "finished" && "other" !in marks()) discovery.other("Opened the \"other\" one, ő")
        }
        assertEquals(lines.count { it.startsWith("{\"kind\":\"mark\"") }, samples(Discovery.MARK_KEY).size)
        assertEquals(lines.count { it.startsWith("{\"kind\":\"answer\"") }, samples(Discovery.ANSWER_KEY).size)
        assertEquals(2, samples(Discovery.RESULT_KEY).size)
        assertTrue(samples(Discovery.ANSWER_KEY).size > 6)
        val tap = lines.map(::JSONObject).first { it.optString("phase") == "tap" }
        assertTrue(tap.getLong("ts") > 1_798_473_600_000)
        // The ticks survive the app.
        val again = Discovery(DiscoveryPlan.parse(list, catalog), clock)
        lines.forEach(again::recall)
        assertEquals(mapOf("door" to "changed"), again.state()["ticks"])
        assertEquals(lines, Discovery.lastSession(listOf(lines.first(), "{}") + lines))
    }

    /** Only where the private list is. It prints how long each item takes, without a name of a request. */
    @Test fun thePrivateListFitsTheCatalogAndThePace() {
        val file = File("../../catalog/private/discovery.json")
        if (!file.exists()) return
        list = file.readText()
        catalog = Catalog.parse(File("../../catalog/signals.json").readText(), File("../../catalog/private/signals.json").readText())
        val plan = DiscoveryPlan.parse(list, catalog)
        val root = JSONObject(list!!).getJSONObject("items")
        assertEquals("an item without any request", root.length(), plan.known.size)
        for (id in plan.known) assertEquals(id, root.getJSONArray(id).length(), plan.requests(id, false).size)
        assertTrue(plan.known.all { plan.requests(it, false).size in 1..6 })
        val windows = plan.known.filter { it.startsWith("window-") }
        assertEquals(4, windows.size)
        assertEquals("each window has an ECU of its own", 4, windows.map { id -> plan.requests(id, false).map { "$it".substringBeforeLast(' ') }.toSet().single() }.toSet().size)
        val rows = mutableListOf<String>()
        for ((id, isWide) in plan.known.map { it to false } + listOf("mirrors", "defrost-rear", "seat-passenger", "window-lock").map { it to true }) {
            File(folder.root, "samples.db").delete()
            val go = go(id, isWide = isWide)
            drive(if (isWide) 400 else 110) { go() }
            assertEquals("$id ${marks()}", "finished", marks().last())
            val chosen = lines.map(::JSONObject).first { it.optString("phase") == "chosen" }
            assertEquals(id, isWide, chosen.getBoolean("wide"))
            assertEquals(id, plan.requests(id, isWide).map { "$it" }, chosen.getJSONArray("requests").let { all -> List(all.length(), all::getString) })
            val times = times()
            rows += "$id${if (isWide) " (wide)" else ""}: ${plan.requests(id, isWide).size} requests, ready ${times[0] / 100 / 10.0} s, steps ${times.drop(1).map { it / 100 / 10.0 }} s"
        }
        println(rows.joinToString("\n"))
    }
}
