package com.veszelovszki.car.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class UploaderTest {
    @get:Rule val folder = TemporaryFolder()
    private val clock = FakeClock()
    private val server = FakeServer()
    private lateinit var store: Store
    private lateinit var uploader: Uploader
    private val hour = 60 * 60_000L

    @Before fun open() {
        store = Store.open(File(folder.root, "samples.db")) {}
        uploader = Uploader(store, server.url, "secret", clock) {}
    }

    @After fun close() = server.close()

    private fun drive(samples: Int) = repeat(samples) {
        clock.pass(1_000)
        store.record(clock.wall(), listOf(Reading("rpm", num = it + 0.25)))
    }

    private fun onPhone() = store.unconfirmed(100_000).size + store.confirmedOnce(100_000, Long.MAX_VALUE / 2).size

    @Test fun `a sample leaves the phone only after a second 200, an hour after the first`() {
        drive(3)
        assertTrue(uploader.sendAll())
        assertEquals(0, store.pending)
        assertEquals(listOf(1L, 2, 3), server.samples.keys.toList())
        clock.pass(hour - 1)
        assertTrue(uploader.sendAll())
        assertEquals("nothing to send yet", 1, server.requests.size)
        clock.pass(1)
        assertTrue(uploader.sendAll())
        assertEquals(listOf(listOf(1L, 2, 3), listOf(1L, 2, 3)), server.requests)
        assertEquals(0, onPhone())
    }

    @Test fun `a server that forgets confirmed samples gets them back`() {
        drive(10)
        uploader.sendAll()
        val before = server.samples.toMap()
        server.samples.keys.removeIf { it > 4 }
        clock.pass(hour)
        drive(2)
        assertTrue(uploader.sendAll())
        assertEquals(listOf(11L, 12), server.requests[1])
        assertEquals("new ones first", (1L..10).toList(), server.requests[2])
        assertEquals(before, server.samples.filterKeys { it <= 10 })
    }

    @Test fun `big backlogs go in batches`() {
        drive(4_500)
        assertTrue(uploader.sendAll())
        assertEquals(listOf(2_000, 2_000, 500), server.requests.map { it.size })
        assertEquals(4_500, server.samples.size)
    }

    @Test fun `an answer lost on the way means sending again, unchanged`() {
        drive(3)
        server.swallowAnswers = 1
        assertFalse(uploader.sendAll())
        assertEquals(3, store.pending)
        assertTrue(uploader.error!!, "can't reach the NAS" in uploader.error!!)
        assertTrue(uploader.sendAll())
        assertNull(uploader.error)
        assertEquals("no conflict", 0, store.refused)
        assertEquals(3, server.samples.size)
    }

    @Test fun `one refused sample is set aside and the rest go on`() {
        for (status in listOf(400, 409)) {
            drive(5)
            val bad = store.unconfirmed(10)[2].seq
            server.refuse = { batch ->
                if (batch.any { it.getLong("seq") == bad }) status to """{"error":"no","seq":$bad}""" else null
            }
            assertTrue(uploader.sendAll())
            assertEquals(0, store.pending)
            assertFalse(bad in server.samples)
        }
        assertEquals(2, store.refused)
        assertEquals(8, server.samples.size)
    }

    @Test fun `nothing is confirmed, deleted, or set aside on any other answer`() {
        drive(5)
        val answers = listOf(
            201 to "{}", 204 to "", 302 to "", 400 to """{"error":"unknown field"}""", 400 to "not JSON",
            400 to """{"error":"a stranger","seq":77}""", 403 to "{}", 404 to "", 413 to "{}", 500 to "{}", 503 to "",
        )
        for (answer in answers) {
            server.refuse = { answer }
            assertFalse("$answer", uploader.sendAll())
            assertEquals("$answer", 5, store.pending)
            assertEquals("$answer", 0, store.refused)
        }
        server.refuse = { null }
        assertTrue(uploader.sendAll())
        assertEquals(5, server.samples.size)
    }

    @Test fun `without a token or a server it keeps everything and says so`() {
        drive(1)
        val off = Uploader(store, server.url, "", clock) {}
        assertFalse(off.sendAll())
        assertTrue("Uploads are off" in off.error!!)
        val nowhere = Uploader(store, "", "secret", clock) {}
        assertFalse(nowhere.sendAll())
        assertTrue("no server" in nowhere.error!!)
        assertFalse(Uploader(store, server.url, "wrong", clock) {}.sendAll())
        assertEquals(1, store.pending)
        assertTrue(server.requests.isEmpty())
    }
}
