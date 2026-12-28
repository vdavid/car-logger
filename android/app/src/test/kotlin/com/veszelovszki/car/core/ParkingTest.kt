package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** On a made-up street through Trafalgar Square, London. Everything is in meters along it. */
class ParkingTest {
    private val clock = FakeClock()
    private var saved = ParkingRecord()

    private inner class Sky : Locator {
        var onFix: ((Fix) -> Unit)? = null
        var until = 0L
        var listenedMs = 0L
        val isOn get() = onFix != null && clock.mono() < until
        override fun listen(forMs: Long, onFix: (Fix) -> Unit) {
            this.onFix = onFix
            until = clock.mono() + forMs
        }
        override fun stop() { onFix = null }
    }
    private val sky = Sky()
    private var parking = start()
    private fun start(lastAnswer: Long = 0, km: Double? = null) = Parking(clock, sky, saved, lastAnswer, km, save = { saved = it })

    private var at = 0.0
    private fun spotAt(meters: Double) = Spot(51.508 + meters / 111_195, -0.1281, 0.0)

    /** Where the spot is along the street. */
    private val where get() = Parking.distance(spotAt(0.0), parking.parked!!.spot!!)
    private val radius get() = parking.parked!!.spot!!.radiusM

    /** One second. [accuracy] null means that the phone can't tell where it is. */
    private fun second(phoneAt: Double, accuracy: Double?) {
        clock.pass(1_000)
        if (!sky.isOn) return
        sky.listenedMs += 1_000
        if (accuracy != null) spotAt(phoneAt).let { sky.onFix!!(Fix(it.lat, it.lon, accuracy, clock.mono())) }
    }
    private fun drive(kmh: Int, seconds: Int, accuracy: Double? = 6.0) = repeat(seconds) {
        at += kmh / 3.6
        second(at, accuracy)
        parking.speed(kmh.toDouble())
    }
    private fun walk(seconds: Int, speed: Double = 1.4, accuracy: Double? = 6.0) {
        var phone = at
        repeat(seconds) { phone += speed; second(phone, accuracy) }
    }

    @Test fun `a drive ends, and the car is where it stopped, not where the phone went`() {
        parking.live()
        assertNull(parking.parked)
        drive(50, 60)
        assertEquals("not on the open road", 0, sky.listenedMs)
        drive(10, 8)
        drive(0, 5)
        val stopped = clock.wall()
        walk(8) // It takes that long until the car counts as silent.
        parking.gone(wasLost = false)
        walk(120)
        assertEquals(stopped, parking.parked!!.at)
        assertEquals(at, where, 1.0)
        assertTrue("$radius", radius <= 15)
        assertTrue("${sky.listenedMs}", sky.listenedMs < 20_000)
        assertEquals(ParkingRecord(stopped, isStill = true, parking.parked!!.spot), saved)
    }

    @Test fun `in a garage without GPS, the place before the entrance stays, and says how rough it is`() {
        parking.live()
        drive(50, 60)
        drive(10, 10)
        val entrance = at
        drive(10, 30, accuracy = null)
        drive(0, 60, accuracy = null)
        parking.gone(wasLost = false)
        walk(100, accuracy = null)
        assertEquals(entrance, where, 1.0)
        assertTrue("$radius", radius >= at - entrance && radius < at - entrance + 20)
    }

    @Test fun `coming out of the garage doesn't move the car there`() {
        parking.live()
        drive(50, 60)
        drive(10, 10)
        drive(0, 5, accuracy = null)
        val stopped = where()
        parking.gone(wasLost = false)
        walk(40, accuracy = null)
        walk(20)
        assertEquals(stopped, where, 1.0)
    }
    private fun where() = Parking.distance(spotAt(0.0), saved.spot!!)

    @Test fun `without any earlier fix, one from the walk away counts, as rough as it is`() {
        parking.live()
        drive(30, 5, accuracy = null)
        drive(0, 40, accuracy = null)
        parking.gone(wasLost = false)
        assertNull(parking.parked!!.spot)
        walk(30, accuracy = null)
        walk(5)
        assertTrue("$radius", Math.abs(where - at) <= radius && radius > 45)
    }

    @Test fun `a dropout at speed never parks the car`() {
        parking.live()
        drive(50, 60)
        drive(10, 10)
        drive(50, 5)
        parking.gone(wasLost = true)
        assertNull(parking.parked)
        assertFalse(sky.isOn)
        assertEquals(ParkingRecord(), saved)
        assertNull(start(clock.wall()).parked)
    }

    @Test fun `a dropout at a red light clears itself once the phone rides on`() {
        parking.live()
        drive(50, 60)
        drive(0, 10)
        parking.gone(wasLost = true)
        assertNotNull(parking.parked)
        walk(10, speed = 0.0)
        walk(30, speed = 12.0)
        assertNull(parking.parked)
        assertEquals(ParkingRecord(), saved)
    }

    @Test fun `a dropout at a red light ends with the next connection`() {
        parking.live()
        drive(50, 60)
        drive(0, 10)
        parking.gone(wasLost = true)
        parking.live()
        assertNull(parking.parked)
        drive(50, 60)
        drive(0, 10)
        parking.gone(wasLost = false)
        assertEquals(at, where, 1.0)
    }

    @Test fun `walking off with the adapter out of range is parking`() {
        parking.live()
        drive(50, 60)
        drive(0, 10)
        parking.gone(wasLost = true)
        walk(70)
        assertEquals(at, where, 1.0)
    }

    @Test fun `switching the car on and off again changes nothing, also without GPS`() {
        parking.live()
        drive(50, 60)
        drive(10, 10)
        drive(0, 10)
        parking.gone(wasLost = false)
        val before = parking.parked
        clock.pass(3_600_000)
        parking.live()
        drive(0, 60, accuracy = null)
        parking.gone(wasLost = false)
        assertEquals(before, parking.parked)
        parking.live()
        parking.gone(wasLost = true)
        assertEquals("not even a speed", before, parking.parked)
    }

    @Test fun `a new drive replaces the spot, or leaves none`() {
        parking.live()
        drive(50, 60)
        drive(0, 10)
        parking.gone(wasLost = false)
        parking.live()
        drive(50, 300, accuracy = null)
        assertEquals("as soon as it moves", ParkingRecord(), saved.copy(spot = null))
        drive(0, 60, accuracy = null)
        parking.gone(wasLost = false)
        assertNotNull(parking.parked)
        assertNull(parking.parked!!.spot)
    }

    @Test fun `a car that was away without the phone isn't where the phone left it`() {
        saved = ParkingRecord(1_000, isStill = true, spotAt(0.0).copy(radiusM = 5.0))
        parking = start(km = 380_400.0)
        assertNotNull(parking.parked)
        parking.live()
        drive(0, 3, accuracy = null)
        parking.odometer(380_401.0)
        assertNotNull("whole kilometers", saved.spot)
        parking.gone(wasLost = false)
        parking.live()
        drive(0, 3, accuracy = null)
        parking.odometer(380_409.0)
        parking.gone(wasLost = false)
        assertNull(parking.parked!!.spot)
        assertTrue(parking.parked!!.at > 1_000)
    }

    @Test fun `the odometer of a normal drive keeps the spot`() {
        parking = start(km = 380_400.0)
        parking.live()
        parking.odometer(380_400.0)
        drive(60, 300)
        drive(10, 10)
        drive(0, 12)
        parking.odometer(380_405.0)
        parking.gone(wasLost = false)
        assertEquals(at, where, 1.0)
    }

    @Test fun `when Android stops the app, a standing car is parked, and a moving one is anywhere`() {
        parking.live()
        drive(50, 60)
        drive(0, 10)
        assertNull("nobody said so yet", saved.parkedAt)
        val crashed = start(lastAnswer = 5_000)
        assertEquals(5_000, crashed.parked!!.at)
        assertNotNull(crashed.parked!!.spot)
        drive(50, 1)
        assertNull(start(lastAnswer = 5_000).parked)
    }

    @Test fun `an approximate location is none`() {
        parking.live()
        drive(50, 60, accuracy = 2_000.0)
        drive(0, 60, accuracy = 2_000.0)
        parking.gone(wasLost = false)
        walk(70, accuracy = 2_000.0)
        assertNull(parking.parked!!.spot)
    }

    @Test fun `a traffic jam doesn't keep the location on`() {
        parking.live()
        drive(50, 60)
        repeat(60) { drive(8, 10); drive(0, 20) } // Half an hour.
        assertTrue("${sky.listenedMs}", sky.listenedMs < 10 * 60_000)
    }

    @Test fun `coordinates don't end up in a log by accident`() {
        assertFalse("51" in "${spotAt(0.0)} ${Fix(51.5, -0.1, 5.0, 0)} ${ParkingRecord(1, true, spotAt(0.0))}")
    }
}
