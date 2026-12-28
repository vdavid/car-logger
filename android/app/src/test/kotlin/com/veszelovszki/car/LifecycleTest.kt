package com.veszelovszki.car

import android.Manifest
import android.app.Application
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Intent
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Tier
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

@RunWith(RobolectricTestRunner::class)
class LifecycleTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val bluetooth = app.getSystemService(BluetoothManager::class.java).adapter

    @Before fun allow() = shadowOf(app).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT)

    private fun startedBy(address: String, name: String, kind: Int?): Boolean {
        val device = bluetooth.getRemoteDevice(address)
        shadowOf(device).setName(name)
        shadowOf(device).setBluetoothClass(
            kind?.let { BluetoothClass::class.java.getDeclaredConstructor(Int::class.java).apply { isAccessible = true }.newInstance(it) },
        )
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

    @Test fun `the adapter and the car's hands-free start it, headphones don't`() {
        assertTrue(startedBy("00:11:22:33:44:01", "OBDII", BluetoothClass.Device.Major.UNCATEGORIZED))
        assertTrue(startedBy("00:11:22:33:44:02", "Toyota Touch", BluetoothClass.Device.AUDIO_VIDEO_HANDSFREE))
        assertTrue(startedBy("00:11:22:33:44:03", "Something", null))
        assertFalse(startedBy("00:11:22:33:44:04", "Buds", BluetoothClass.Device.AUDIO_VIDEO_WEARABLE_HEADSET))
        assertFalse(startedBy("00:11:22:33:44:05", "Watch", BluetoothClass.Device.WEARABLE_WRIST_WATCH))
    }

    @Test fun `a reboot starts it, and its own connection attempts don't extend it`() {
        StartReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertNotNull(shadowOf(app).nextStartedService)
        val service = Robolectric.buildService(CarService::class.java).create()
        assertFalse(startedBy("00:11:22:33:44:01", "OBDII", null))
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
        assertEquals("Disconnected", AppState.link.detail)
        service.destroy()
    }

    @Test fun `without the permission it says so and doesn't start`() {
        shadowOf(app).denyPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup()
        assertEquals(Phase.NO_PERMISSION, AppState.link.phase)
        assertNull(shadowOf(app).nextStartedService)
        activity.pause().stop().destroy()
        assertFalse(MainActivity.isVisible)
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
    }
}
