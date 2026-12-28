package com.veszelovszki.car

import android.Manifest
import android.app.Application
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Intent
import android.os.SystemClock
import com.google.android.gms.common.internal.safeparcel.SafeParcelableSerializer
import com.google.android.gms.location.ActivityTransitionEvent
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.elm.ElmEvent
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.io.File

@RunWith(RobolectricTestRunner::class)
class LifecycleTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val bluetooth = app.getSystemService(BluetoothManager::class.java).adapter

    @Before fun allow() = shadowOf(app).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT)

    private fun startedBy(address: String, name: String?): Boolean {
        val device = bluetooth.getRemoteDevice(address)
        shadowOf(device).setName(name)
        StartReceiver().onReceive(app, Intent(BluetoothDevice.ACTION_ACL_CONNECTED).putExtra(BluetoothDevice.EXTRA_DEVICE, device))
        return shadowOf(app).nextStartedService?.component?.className == CarService::class.java.name
    }

    private fun waitFor(what: String, condition: () -> Boolean) {
        val end = System.nanoTime() + 5_000_000_000
        while (!condition()) {
            assertTrue("never: $what, but ${AppState.status}", System.nanoTime() < end)
            Thread.sleep(10)
        }
    }

    @Test fun `only the adapter's connection starts it`() {
        assertTrue(startedBy("00:11:22:33:44:01", "OBDII"))
        for (other in listOf("Garmin", "Buds", "Ugreen-70601", null)) assertFalse("$other", startedBy("00:11:22:33:44:03", other))
    }

    @Test fun `a reboot starts it, and its own connection attempts don't extend it`() {
        StartReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertNotNull(shadowOf(app).nextStartedService)
        val service = Robolectric.buildService(CarService::class.java).create()
        assertFalse(startedBy("00:11:22:33:44:01", "OBDII"))
        service.destroy()
        assertFalse(CarService.isRunning)
    }

    @Test fun `the service opens everything from the APK and says why it can't connect`() {
        shadowOf(bluetooth).setEnabled(false)
        val service = Robolectric.buildService(CarService::class.java, Intent()).create().startCommand(0, 1)
        waitFor("Bluetooth off") { AppState.link.phase == Phase.BLUETOOTH_OFF }
        assertNotNull(AppState.store)
        shadowOf(bluetooth).setEnabled(true)
        service.startCommand(0, 2)
        waitFor("not paired") { AppState.link.phase == Phase.NOT_PAIRED }
        CarService.stop(app)
        service.withIntent(shadowOf(app).nextStartedService).startCommand(0, 3)
        waitFor("stopped") {
            shadowOf(android.os.Looper.getMainLooper()).idle()
            AppState.link.phase == Phase.STOPPED
        }
        assertEquals("You stopped it.", AppState.link.detail)
        service.destroy()
    }

    private fun ride(type: Int = DetectedActivity.IN_VEHICLE, transition: Int = 0, ageMinutes: Long = 0): Boolean {
        val at = SystemClock.elapsedRealtimeNanos() - ageMinutes * 60_000_000_000
        val intent = Intent()
        SafeParcelableSerializer.serializeToIntentExtra(
            ActivityTransitionResult(listOf(ActivityTransitionEvent(type, transition, at))), intent,
            "com.google.android.location.internal.EXTRA_ACTIVITY_TRANSITION_RESULT",
        )
        VehicleReceiver().onReceive(app, intent)
        return shadowOf(app).nextStartedService != null
    }

    @Test fun `entering a vehicle starts one search, however often the bus stops`() {
        SystemClock.setCurrentTimeMillis(3_600_000)
        assertFalse("walking", ride(type = DetectedActivity.WALKING))
        assertFalse("getting out", ride(transition = 1))
        assertFalse("an old event", ride(ageMinutes = 6))
        assertFalse("nothing in it", VehicleReceiver().onReceive(app, Intent()).let { shadowOf(app).nextStartedService != null })
        assertTrue(ride())
        repeat(5) { assertFalse(ride()) }

        VehicleWatch.entered(app, System.currentTimeMillis() + 31 * 60_000)
        assertNotNull("half an hour later", shadowOf(app).nextStartedService)
        VehicleWatch.found(app)
        assertTrue("right after a drive in the Prius", ride())
        VehicleWatch.found(app)
    }

    @Test fun `a vehicle doesn't touch a running search`() {
        val service = Robolectric.buildService(CarService::class.java).create()
        assertFalse(ride())
        service.destroy()
        assertTrue(ride())
        VehicleWatch.found(app)
    }

    @Test fun `nothing technical reaches the screen`() {
        val shown = File("src/main/kotlin/com/veszelovszki/car").walk().filter { it.extension == "kt" }
            .flatMap { Regex("""setLink\([^\n]*""").findAll(it.readText()) }.map { it.value }.toList()
        assertTrue(shown.size > 5)
        for (call in shown) assertFalse(call, "message" in call || "$" in call)
    }

    @Test fun `the journal hands out its last lines, whole`() {
        val file = File.createTempFile("elm", ".jsonl").also { it.deleteOnExit() }
        val journal = Journal(file)
        assertEquals(emptyList<String>(), journal.tail(5))
        file.writeText("x".repeat(5_000_000) + "\n")
        repeat(50) { journal.append(ElmEvent.Request("01%02X".format(it))) }
        assertEquals(50, journal.tail(2_000).size)
        assertEquals(listOf("0130", "0131"), journal.tail(2).map { JSONObject(it).getString("command") })
    }

    @Test fun `without the permission it says so and doesn't start`() {
        shadowOf(app).denyPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup()
        assertEquals(Phase.NO_PERMISSION, AppState.link.phase)
        assertNull(shadowOf(app).nextStartedService)
        activity.pause().stop().destroy()
        assertFalse(MainActivity.isVisible)
    }

    @Test fun `a value from an earlier run never replaces a new one`() {
        AppState.recall(500, Tier.once, Reading("recalled_km", num = 1.0))
        AppState.show(1_000, Tier.once, listOf(Reading("recalled_km", num = 2.0)))
        AppState.recall(500, Tier.once, Reading("recalled_km", num = 1.0))
        val signal = JSONObject(AppState.toJson(2_000)).getJSONObject("signals").getJSONObject("recalled_km")
        assertEquals(1_000, signal.getLong("ts"))
        assertEquals(2.0, signal.getDouble("num"), 0.0)
    }

    @Test fun `the state has the contract's shape`() {
        AppState.show(1_000, Tier.fast, listOf(Reading("speed_kmh", num = 50.0), Reading("mil", text = "off")))
        AppState.setLink(Phase.ADAPTER_ONLY, "It's \"off\"")
        val state = JSONObject(AppState.toJson(2_000))
        assertEquals(2_000, state.getLong("now"))
        assertEquals("adapter-only", state.getJSONObject("link").getString("phase"))
        assertEquals("It's \"off\"", state.getJSONObject("link").getString("detail"))
        val speed = state.getJSONObject("signals").getJSONObject("speed_kmh")
        assertEquals(50.0, speed.getDouble("num"), 0.0)
        assertEquals("fast", speed.getString("tier"))
        assertFalse(speed.has("text"))
        assertEquals("off", state.getJSONObject("signals").getJSONObject("mil").getString("text"))
        assertTrue(state.getJSONObject("upload").has("pending"))
        assertFalse(state.has("trip"))
        assertEquals(BuildConfig.VERSION_NAME, state.getJSONObject("app").getString("version"))
        assertTrue(state.getJSONObject("app").getString("built").matches(Regex("\\d{4}-\\d\\d-\\d\\d")))
        assertFalse(state.getJSONObject("upload").has("sending"))
        assertFalse(state.has("learningPaused"))
    }

    @Test fun `the trips have the contract's shape`() {
        val store = Car.get(app).store
        store.record(1_798_473_700_000, listOf(Reading("speed_kmh", num = 50.0)))
        val trip = JSONArray(AppState.tripsJson(1_798_473_701_000)!!).getJSONObject(0)
        assertEquals(setOf("id", "startedAt", "maxKmh", "movingMs", "electricMs"), trip.keys().asSequence().toSet())
        assertEquals(1_798_473_700_000, JSONArray(AppState.tripsJson(1_798_474_701_000)!!).getJSONObject(0).getLong("endedAt"))
    }

    @Test fun `the switches survive a restart, and the page can't invent one`() {
        Settings.save(app, "learnDoors", false)
        Settings.save(app, "clearFaultCodes", true)
        Settings.load(app)
        val settings = JSONObject(AppState.toJson(2_000)).getJSONObject("settings")
        assertEquals("""{"keepScreenOn":true,"learnDoors":false}""", settings.toString())
        Settings.save(app, "learnDoors", true)
    }

    @Test fun `without the permission, the state says why it can't start by itself`() {
        VehicleWatch.register(app)
        assertEquals("no-permission", JSONObject(AppState.toJson(2_000)).getString("autoStart"))
    }
}
