package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FuelTest {
    private var total = Burned(0.0, 0.0)
    private val stretches = mutableListOf<Pair<Long, Burned>>()
    private val meter = FuelMeter { ts, more ->
        total += more
        stretches += ts to more
    }
    private var ts = 1_798_473_600_000L

    private fun read(key: String, num: Double) = meter.read(ts, Reading(key, num = num))

    /** As the car answers: rpm and speed every second, the air flow every [airEvery] seconds, a bit after rpm. */
    private fun drive(seconds: Int, kmh: Double, rpm: Double, air: Double?, airEvery: Int = 3) = repeat(seconds) {
        read("rpm", rpm)
        ts += 200
        if (air != null && it % airEvery == 0) read("maf_g_s", air)
        ts += 300
        read("speed_kmh", kmh)
        ts += 500
    }

    @Test fun `air becomes liters`() {
        // 10 g/s for an hour: 36 kg of air, 2.55 kg of E10, 3.41 l.
        drive(3_600, 70.0, 1_800.0, 10.0)
        assertEquals(3.41, total.liters, 0.02)
        assertEquals(70.0, total.km, 0.1)
    }

    @Test fun `with the engine off, it needs no air flow and burns nothing`() {
        drive(360, 40.0, 0.0, null)
        assertEquals(Burned(0.0, 4.0).km, total.km, 0.02)
        assertEquals(0.0, total.liters, 0.0)
    }

    @Test fun `standing with the engine on burns without km`() {
        drive(600, 0.0, 1_290.0, 3.0)
        assertEquals(0.0, total.km, 0.0)
        assertEquals(3.0 * 0.3413 / 6, total.liters, 0.003)
    }

    @Test fun `rpm carries the flow between two readings of it`() {
        drive(4, 50.0, 1_500.0, 6.0)
        val before = total.liters
        // Twice the turns with the same air for each, long before the next flow.
        drive(10, 50.0, 3_000.0, 12.0, airEvery = 9)
        drive(1, 50.0, 0.0, null)
        assertEquals(12.0 * 0.3413 / 360, total.liters - before, 0.002)
    }

    @Test fun `without an air flow, neither the liters nor the km count`() {
        drive(300, 60.0, 1_700.0, null)
        assertEquals(Burned(0.0, 0.0), total)
        assertEquals(5.0, meter.drivenKm, 0.03)
    }

    @Test fun `while nobody can ask for the air flow, the battery's km don't count either`() {
        drive(300, 60.0, 1_700.0, 9.0)
        val before = total
        meter.isAsked = false
        repeat(5) {
            drive(60, 60.0, 0.0, null)
            drive(60, 60.0, 1_700.0, null)
        }
        assertEquals("or the average would fall for nothing", before, total)
        meter.isAsked = true
        drive(300, 60.0, 1_700.0, 9.0)
        assertEquals(before.liters / before.km, total.liters / total.km, 0.002)
    }

    @Test fun `once an engine stretch got lost, the battery's km wait for the next air flow`() {
        drive(60, 60.0, 1_700.0, 9.0)
        drive(120, 60.0, 1_700.0, null)
        val before = total
        drive(60, 60.0, 0.0, null)
        assertEquals(before, total)
        drive(30, 60.0, 1_700.0, 9.0)
        drive(60, 60.0, 0.0, null)
        assertEquals(before.km + 1.5, total.km, 0.05)
    }

    @Test fun `a silence and an rpm from before a start are left out`() {
        drive(30, 60.0, 1_700.0, 9.0)
        val before = total
        ts += 60_000
        read("speed_kmh", 60.0)
        assertEquals(before, total)
        // rpm says it's cranking, and the air says it runs.
        read("rpm", 40.0)
        read("maf_g_s", 9.0)
        drive(5, 60.0, 0.0, null)
        assertEquals(before.liters, total.liters, 0.005)
    }

    @Test fun `a rich mixture burns more, while it's known`() {
        read("lambda_commanded", 0.9)
        drive(28, 60.0, 1_700.0, 9.0)
        assertEquals(9.0 * 0.3413 / 0.9 / 3_600, total.liters / total.km / 60, 0.00003)
    }

    // The tank

    private fun refuel(on: String, km: Int?, liters: Double) = Fueling(on, km, liters)
    private val log = refuelsOf(listOf(refuel("2026-12-20", 1_500, 27.5), refuel("2026-11-01", 500, 30.0), refuel("2026-12-01", 1_000, 27.5)))

    /** 5 l/100 km on every km but [missing]. */
    private fun book(until: Int = 1_700, missing: IntRange = IntRange.EMPTY) =
        FuelBook((400 until until).filter { it !in missing }.associateWith { Burned(0.05, 1.0) })

    @Test fun `the last refuel starts the tank, in whatever order they come`() {
        val tank = book().tank(log, 1_700)!!
        assertEquals("2026-12-20" to 200, tank.on to tank.km)
        assertEquals(10.0, tank.counted.liters, 0.001)
        assertNull("the odometer is older than that", book().tank(log, 1_400))
        assertNull(book().tank(emptyList(), 1_700))
    }

    @Test fun `a last refuel without a real km leaves the tank unknown`() {
        assertEquals(emptyList<Refuel>(), refuelsOf(listOf(refuel("2026-12-01", 1_000, 30.0), refuel("2026-12-20", null, 30.0))))
        assertEquals(
            "and one in the middle ends the chain",
            listOf(1_500), refuelsOf(listOf(refuel("2026-11-01", 500, 3.0), refuel("2026-12-01", null, 3.0), refuel("2026-12-20", 1_500, 3.0))).map { it.km },
        )
    }

    @Test fun `two full tanks check the count against the pump`() {
        val check = book().check(log)
        assertTrue(check.isChecked)
        assertEquals("27.5 l at the pump, 25 l counted", 1.1, check.factor, 0.0001)
    }

    @Test fun `a tank with a hole or an odd number checks nothing`() {
        assertEquals(FuelBook.Check(1.0, false), book(missing = 600..700).check(log))
        val half = log.map { if (it.km == 1_500) it.copy(liters = 12.0) else it }
        assertFalse(book().check(half).isChecked)
        assertFalse(FuelBook(emptyMap()).check(log).isChecked)
    }

    @Test fun `two part-filled tanks check nothing, and one odd tank among good ones doesn't matter`() {
        // 25 l counted each. Filled up to 85%, then the rest with the next one.
        fun refuels(vararg liters: Double) = liters.mapIndexed { i, it -> Refuel("2026-0${i + 1}-01", 1_000 + i * 500, it) }
        fun check(vararg liters: Double) = FuelBook((900 until 4_000).associateWith { Burned(0.05, 1.0) }).check(refuels(30.0, *liters))
        assertFalse(check(21.5, 28.5).isChecked)
        assertFalse("one is no comparison", check(26.0).isChecked)
        assertTrue(check(26.0, 26.5).isChecked)
        val odd = check(26.0, 21.0, 26.5)
        assertTrue(odd.isChecked)
        assertEquals(1.05, odd.factor, 0.001)
        assertFalse("two of four aren't most", check(26.0, 21.0, 26.5, 30.5).isChecked)
    }

    @Test fun `it has a source only once something burned`() {
        val book = FuelBook(mapOf(1 to Burned(0.0, 1.0)))
        assertFalse(book.hasSource)
        book.add(1, Burned(0.01, 0.1))
        assertTrue(book.hasSource)
    }

    // A trip

    private val burnedAt = mutableMapOf<Int, Burned>()
    private val start = ts
    private val trip = TripMeter(TripSummary("a", start, start)) { km, more -> burnedAt.merge(km, more, Burned::plus) }

    private fun read(vararg values: Pair<String, Double>) = values.forEach { (key, num) -> trip.read(ts, Reading(key, num = num)) }

    @Test fun `a trip knows its start, its marks, and what braking won`() {
        read("outside_c" to -3.0, "coolant_c" to 7.0)
        repeat(360) { // 6 km at 60 with the engine, and the odometer comes late.
            read("rpm" to 1_700.0)
            ts += 200
            if (it % 3 == 0) read("maf_g_s" to 9.0)
            if (it == 60) read("odometer_km" to 1_001.0)
            if (it == 180) read("coolant_c" to 61.0, "outside_c" to 5.0)
            ts += 300
            read("speed_kmh" to 60.0)
            ts += 500
        }
        repeat(20) {
            read("rpm" to 0.0, "hv_current_a" to -50.0)
            ts += 500
            read("speed_kmh" to 30.0)
            ts += 500
        }
        val summary = trip.summary
        assertEquals(-3.0 to 7.0, summary.outsideC to summary.coolantStartC)
        assertEquals(3.0, summary.warmKm!!, 0.1)
        assertEquals(listOf(1, 2, 3, 5), summary.marks.map { it.first })
        assertEquals(summary.fuelL!! / 6 * 3, summary.marks[2].second, 0.01)
        assertEquals(50 * 201.6 * 19 / 3_600_000, summary.regenKwh!!, 0.001)
        assertTrue(trip.isCounted)
        assertEquals("nothing gets lost before the odometer", summary.fuelL!!, burnedAt.values.sumOf { it.liters }, 1e-9)
        assertTrue("$burnedAt", burnedAt.keys.first() == 1_001 && burnedAt.keys.last() in 1_005..1_006)

        val shown = summary.fields(isRunning = true, fuelFactor = 1.1)
        assertEquals(summary.fuelL * 1.1, shown["fuelL"] as Double, 1e-9)
        assertTrue("fuelL" !in summary.fields(isRunning = true) && "marks" !in summary.fields(isRunning = true))
    }

    @Test fun `a trip whose engine tells nothing isn't counted, however far it went on the battery`() {
        fun go(seconds: Int, rpm: Double) = repeat(seconds) {
            read("rpm" to rpm)
            ts += 1_000
            read("speed_kmh" to 50.0)
        }
        go(60, 0.0)
        assertTrue(trip.isCounted)
        go(60, 1_700.0)
        assertFalse(trip.isCounted)
    }
}
