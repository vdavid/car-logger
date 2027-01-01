package com.veszelovszki.car

import android.Manifest
import android.app.Application
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import android.location.Location
import android.location.LocationManager
import android.os.Looper
import android.os.SystemClock
import com.google.android.gms.common.internal.safeparcel.SafeParcelableSerializer
import com.google.android.gms.location.ActivityTransitionEvent
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import com.veszelovszki.car.core.Capture
import com.veszelovszki.car.core.CaptureLog
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.Fix
import com.veszelovszki.car.core.Locator
import com.veszelovszki.car.core.Outcome
import com.veszelovszki.car.core.Parking
import com.veszelovszki.car.core.ParkingRecord
import com.veszelovszki.car.core.PhoneClock
import com.veszelovszki.car.core.Reading
import com.veszelovszki.car.core.Spot
import com.veszelovszki.car.core.Store
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.elm.ElmEvent
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowAlertDialog
import java.io.File
import java.time.Duration
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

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

    private fun waitFor(what: String, seconds: Int = 5, condition: () -> Boolean) {
        val end = System.nanoTime() + seconds * 1_000_000_000L
        while (!condition()) {
            assertTrue("never: $what, but ${AppState.status}", System.nanoTime() < end)
            Thread.sleep(10)
        }
    }

    @Test fun `closing the app ends Discovery mode, and keeps what it found`() {
        val car = Car.get(app)
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup()
        car.discovery.start()
        assertTrue(car.discovery.isOn)
        val before = buildList { car.discoveries.forEach(::add) }
        activity.pause().stop()
        assertFalse(car.discovery.isOn)
        val after = buildList { car.discoveries.forEach(::add) }
        assertEquals(before, after.dropLast(1))
        assertEquals("left", JSONObject(after.last()).getString("why"))
        activity.destroy()
    }

    @Test fun `only the adapter's connection starts it`() {
        assertTrue(startedBy("00:11:22:33:44:01", "VLINK"))
        for (other in listOf("Garmin", "Buds", "OBDII", "Ugreen-70601", null)) assertFalse("$other", startedBy("00:11:22:33:44:03", other))
    }

    @Test fun `the name in the settings decides who the adapter is, and an odd one breaks nothing`() {
        assertTrue(Settings.saveAdapterName(app, "  OBD II\n"))
        assertEquals("OBD II", Settings.adapterName)
        assertTrue(startedBy("00:11:22:33:44:03", "obdii"))
        assertFalse(startedBy("00:11:22:33:44:01", "VLINK"))
        shadowOf(bluetooth).setEnabled(true)
        val failure = assertThrows(LinkFailure::class.java) { AdapterConnector(app).connect() }
        assertTrue("${failure.message}", failure.phase == Phase.NOT_PAIRED && "\"OBD II\"" in failure.message!!)
        assertFalse("only written differently", Settings.saveAdapterName(app, "obd-ii"))
        for (odd in listOf("", "   ", "-- !", "\u0000\n")) {
            Settings.saveAdapterName(app, odd)
            assertEquals("VLINK", Settings.adapterName)
        }
        Settings.saveAdapterName(app, "x".repeat(5_000))
        assertEquals(60, Settings.adapterName.length)
        for ((device, wanted, isIt) in listOf(
            Triple("Android-Vlink", "V-LINK", true), Triple("Volvo", "V", false), Triple("v", "V", true), Triple(null, "VLINK", false), Triple("", "", false),
            Triple("VLINK", "", true), Triple("Kék adapter", "KÉK", true), Triple("V-LINK", "Vlinker", false),
        )) assertEquals("$device by $wanted", isIt, AdapterName.matches(device, wanted))
        Settings.saveAdapterName(app, "VLINK")
    }

    @Test fun `only the page gets the names of what's paired`() {
        val names = mapOf("00:11:22:33:44:01" to "V-LINK", "00:11:22:33:44:02" to "Someone's buds")
        shadowOf(bluetooth).setBondedDevices(names.map { (address, name) -> bluetooth.getRemoteDevice(address).also { shadowOf(it).setName(name) } }.toSet())
        AppState.pairedDevices = AdapterConnector.paired(app)
        assertEquals("""["Someone's buds","V-LINK"]""", JSONObject(AppState.toJson(2_000, withSpot = true)).getJSONArray("pairedDevices").toString())
        assertFalse("buds" in AppState.toJson(2_000, withRaw = true))
        AppState.pairedDevices = null
        shadowOf(bluetooth).setBondedDevices(emptySet())
    }

    @Test fun `another adapter starts the learning over, once, and its address stays out of the log`() {
        val car = Car.get(app)
        val silent = car.catalog.requests.first { it.isCandidate }
        fun hush() = car.candidates.record(silent, Outcome.SILENT, moving = false, "NO DATA", 1_798_473_700_000)
        hush()
        assertTrue("nobody knows which one it was before 0.12.0", car.met("00:11:22:33:44:01"))
        assertEquals(0, car.candidates.of(silent).tries)
        assertEquals("on the disk too", 0, car.store.trials().filter { it.request == "$silent" }.sumOf { it.tries })
        hush()
        assertFalse(car.met("00:11:22:33:44:01"))
        assertEquals(1, car.candidates.of(silent).tries)
        car.lastAdapter.edit().remove("asking").apply()
        assertTrue("the same one, asked in a new way", car.met("00:11:22:33:44:01"))
        assertEquals(0, car.candidates.of(silent).tries)
        assertFalse(car.met("00:11:22:33:44:01"))
        assertTrue(car.met("00:11:22:33:44:02"))
        assertFalse(AppState.lastLines(500).any { "33:44" in it })
    }

    @Test fun `switching the listening on starts it again after trouble`() {
        val capture = Capture(CaptureLog(File.createTempFile("captures", ".jsonl")) {}, PhoneClock, { Settings.learnDoors }, {})
        AppState.capture = capture
        capture.giveUp("a test")
        assertTrue(JSONObject(AppState.toJson(2_000)).getBoolean("learningPaused"))
        Settings.save(app, "learnDoors", false)
        assertFalse(capture.isDue())
        Settings.save(app, "learnDoors", true)
        assertTrue(capture.isDue())
        assertFalse(JSONObject(AppState.toJson(2_000)).has("learningPaused"))
        AppState.capture = null
    }

    @Test fun `a reboot starts it, and its own connection attempts don't extend it`() {
        StartReceiver().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertNotNull(shadowOf(app).nextStartedService)
        val service = Robolectric.buildService(CarService::class.java).create()
        assertFalse(startedBy("00:11:22:33:44:01", "VLINK"))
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

    @Test fun `what the page shows is kept in bounds, and nonsense shows nothing`() {
        AppState.show("""{"speed_kmh": 3, "odometer_km": 500, "rpm": 0}""")
        assertEquals(mapOf("speed_kmh" to 3_000L, "odometer_km" to 60_000L, "rpm" to 2_000L), AppState.showing)
        val before = AppState.showing
        AppState.show("""{"rpm": 0, "speed_kmh": 3.0, "odometer_km": 60}""")
        assertTrue("the poller goes by the object", before === AppState.showing)
        for (bad in listOf("", "[]", """{"rpm": "soon"}""", "{}")) {
            AppState.show(bad)
            assertTrue(bad, AppState.showing.isEmpty())
        }
    }

    private fun logged(text: String) = AppState.lastLines(500).count { text in it }

    @Test fun `Reconnect starts a stopped service, and says what came of it`() {
        shadowOf(bluetooth).setEnabled(false)
        AppState.setLink(Phase.STOPPED, "The car isn't nearby.")
        assertTrue(CarService.reconnect(app))
        val service = Robolectric.buildService(CarService::class.java, shadowOf(app).nextStartedService).create().startCommand(0, 1)
        waitFor("Bluetooth off") { AppState.link.phase == Phase.BLUETOOTH_OFF }
        assertFalse(AppState.reconnecting)
        // Now it waits before the next try. A tap skips that, even right after the last one.
        shadowOf(bluetooth).setEnabled(true)
        service.startCommand(0, 2)
        waitFor("not paired") { AppState.link.phase == Phase.NOT_PAIRED }
        service.destroy()
    }

    @Test fun `two taps on Reconnect drop the connection once and make one new one`() {
        val device = bluetooth.getRemoteDevice("00:11:22:33:44:01")
        shadowOf(device).setName("VLINK")
        shadowOf(bluetooth).setBondedDevices(setOf(device))
        shadowOf(bluetooth).setEnabled(true)
        val connected = logged("Connected over")
        val asked = logged("Reconnecting:")
        val service = Robolectric.buildService(CarService::class.java, Intent()).create().startCommand(0, 1)
        waitFor("a connection") { logged("Connected over") == connected + 1 }
        CarService.reconnect(app)
        val tap = shadowOf(app).nextStartedService
        service.withIntent(tap).startCommand(0, 2)
        assertTrue(AppState.reconnecting)
        assertTrue(JSONObject(AppState.toJson(2_000)).getJSONObject("link").getBoolean("reconnecting"))
        assertEquals("Looking for the adapter.", AppState.link.detail)
        service.startCommand(0, 3)
        assertEquals(asked + 1, logged("Reconnecting:"))
        waitFor("a new connection", seconds = 15) { logged("Connected over") == connected + 2 }
        waitFor("the setup") { AppState.link.detail == "Found the adapter, getting it ready." }
        Thread.sleep(300)
        assertEquals("no third one", connected + 2, logged("Connected over"))
        service.destroy()
        shadowOf(bluetooth).setBondedDevices(emptySet())
        assertFalse(AppState.reconnecting)
    }

    @Test fun `a car that's on and silent has a state of its own, and may be driving`() {
        val store = Store.open(File.createTempFile("silent", ".db").also { it.delete(); it.deleteOnExit() }) {}
        val nowhere = object : Locator {
            override fun listen(forMs: Long, onFix: (Fix) -> Unit) {}
            override fun stop() {}
        }
        val recorder = Recorder(store, Parking(PhoneClock, nowhere, store.parking(), 0, null, store::save))
        recorder.live(false)
        assertEquals("Found the adapter, asking the car.", AppState.link.detail)
        assertEquals(Phase.CONNECTING, AppState.link.phase)
        recorder.silent(null)
        assertEquals(Phase.CONNECTING, AppState.link.phase)
        recorder.silent(true)
        assertEquals("car-silent", JSONObject(AppState.toJson(2_000)).getJSONObject("link").getString("phase"))
        assertTrue(AppState.mayBeDriving())
        recorder.silent(false)
        assertEquals(Phase.ADAPTER_ONLY, AppState.link.phase)
        assertFalse(AppState.mayBeDriving())
        AppState.setLink(Phase.STOPPED)
        store.close()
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

    @Test fun `a value says when it changed, for All readings only`() {
        fun changed(withRaw: Boolean = true) =
            JSONObject(AppState.toJson(9_000, withRaw = withRaw)).getJSONObject("signals").getJSONObject("changing").opt("changed")
        fun show(ts: Long, num: Double) = AppState.show(ts, Tier.slow, listOf(Reading("changing", num = num)))
        show(1_000, 5.0)
        show(2_000, 5.0)
        assertNull("nobody saw it change", changed())
        show(3_000, 6.0)
        show(4_000, 6.0)
        assertEquals(3_000, (changed() as Number).toLong())
        assertNull(changed(withRaw = false))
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

    @Test fun `only the page gets the fuel, since the tank comes from the CRM`() {
        val store = Store.open(File.createTempFile("fuel", ".db").also { it.delete(); it.deleteOnExit() }) {}
        val before = AppState.store
        AppState.store = store
        try {
            store.airFlow(isAsked = true)
            store.record(1_000, listOf(Reading("odometer_km", num = 52_000.0)))
            repeat(20) {
                store.record(1_000L * it + 1_000, listOf(Reading("rpm", num = 1_700.0), Reading("maf_g_s", num = 9.0), Reading("speed_kmh", num = 60.0)))
            }
            AppState.setLink(Phase.LIVE)
            val fuel = JSONObject(AppState.toJson(21_000, withSpot = true)).getJSONObject("fuel")
            assertFalse(fuel.getBoolean("checked"))
            assertEquals(setOf("liters", "km", "ts"), fuel.getJSONObject("trip").keys().asSequence().toSet())
            assertFalse(JSONObject(AppState.toJson(21_000)).has("fuel"))
            assertTrue(JSONArray(AppState.tripsJson(21_000)!!).getJSONObject(0).has("fuelL"))
        } finally {
            AppState.store = before
            store.close()
        }
    }

    @Test fun `the switches survive a restart, and the page can't invent one`() {
        Settings.save(app, "learnDoors", false)
        Settings.save(app, "clearFaultCodes", true)
        Settings.load(app)
        val settings = JSONObject(AppState.toJson(2_000)).getJSONObject("settings")
        assertEquals("""{"keepScreenOn":true,"learnDoors":false,"iconDot":true,"adapterName":"VLINK"}""", settings.toString())
        Settings.save(app, "learnDoors", true)
    }

    @Test fun `without the permission, the state says why it can't start by itself`() {
        VehicleWatch.register(app)
        assertEquals("no-permission", JSONObject(AppState.toJson(2_000)).getString("autoStart"))
    }

    private val fine = Manifest.permission.ACCESS_FINE_LOCATION
    private val coarse = Manifest.permission.ACCESS_COARSE_LOCATION
    private val always = Manifest.permission.ACCESS_BACKGROUND_LOCATION

    @Test fun `the location's state names what's missing`() {
        assertEquals(LocationAccess.NO_PERMISSION, LocationAccess.of(app))
        shadowOf(app).grantPermissions(coarse)
        assertEquals(LocationAccess.NOT_PRECISE, LocationAccess.of(app))
        shadowOf(app).grantPermissions(fine)
        assertEquals(LocationAccess.NOT_ALWAYS, LocationAccess.of(app))
        shadowOf(app).grantPermissions(always)
        val manager = app.getSystemService(LocationManager::class.java)
        shadowOf(manager).setLocationEnabled(false)
        assertEquals(LocationAccess.OFF, LocationAccess.of(app))
        shadowOf(manager).setLocationEnabled(true)
        assertEquals(LocationAccess.ON, LocationAccess.of(app))
    }

    @Test fun `the location is asked for once, in two steps`() {
        shadowOf(app).grantPermissions(Manifest.permission.ACTIVITY_RECOGNITION)
        AppState.setLink(Phase.STOPPED)
        fun open() = Robolectric.buildActivity(MainActivity::class.java).setup().also {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(16))
        }
        ShadowAlertDialog.reset()
        val controller = open()
        val activity = controller.get()
        fun requested() = shadowOf(activity).lastRequestedPermission.requestedPermissions.toList()
        val first = ShadowAlertDialog.getLatestAlertDialog()
        assertEquals("Remember where the car is parked?", shadowOf(first).title)
        first.getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals("never together with the background one, or Android ignores both", listOf(fine, coarse), requested())

        shadowOf(app).grantPermissions(fine, coarse)
        activity.onRequestPermissionsResult(5, arrayOf(fine, coarse), intArrayOf(0, 0))
        val second = ShadowAlertDialog.getLatestAlertDialog()
        assertEquals("One more step", shadowOf(second).title)
        second.getButton(AlertDialog.BUTTON_POSITIVE).performClick()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals(listOf(always), requested())
        controller.pause().stop().destroy()

        shadowOf(app).denyPermissions(fine, coarse)
        ShadowAlertDialog.reset()
        open().pause().stop().destroy()
        assertNull("only once", ShadowAlertDialog.getLatestAlertDialog())
    }

    @Test fun `only the page gets the spot`() {
        val spot = Spot(51.508, -0.1281, 12.0)
        AppState.parking = Parking(PhoneClock, PhoneLocator(app), ParkingRecord(1_000, isStill = true, spot), 0, null, save = {})
        val page = JSONObject(AppState.toJson(2_000, withSpot = true)).getJSONObject("parked")
        assertEquals(1_000, page.getLong("at"))
        val fields = page.getJSONObject("spot")
        assertEquals(listOf(51.508, -0.1281, 12.0), listOf("lat", "lon", "radiusM").map(fields::getDouble))
        assertFalse(JSONObject(AppState.toJson(2_000)).getJSONObject("parked").has("spot"))
        AppState.parking!!.live()
        assertFalse(JSONObject(AppState.toJson(2_000, withSpot = true)).has("parked"))
        assertFalse(AppState.lastLines(500).any { "51.508" in it.substringAfter(" ") })
        AppState.parking = null
    }

    @Test fun `the CRM's copy reaches the page's own message and nothing else`() {
        val file = File.createTempFile("crm", ".json").also { it.deleteOnExit() }
        file.writeText(
            """1000
{"generated_at":"2026-03-10T12:00:00Z","maintenance":[],"service":[{"on":"2026-01-01","category":"service/wash","comment":"private words"}],
"fuelings":[],"summary":{"per_km":[],"categories":[],"years":[]}}""",
        )
        AppState.crm = CrmCopy(file, "https://crm.example.com", "private-token", PhoneClock, AppState::log)
        assertTrue("private words" in AppState.crm!!.page!!)
        assertFalse("private" in AppState.toJson(2_000, withSpot = true))
        assertFalse(AppState.lastLines(500).any { "private" in it })
        AppState.crm = null
    }

    @Test fun `without the CRM's settings, a drive schedules no fetch`() {
        val jobs = app.getSystemService(JobScheduler::class.java)
        val car = Car.get(app)
        CrmJob.schedule(app, car)
        assertEquals(car.crm.isOn, jobs.getPendingJob(2) != null)
        jobs.cancel(2)
    }

    @Test fun `walking directions open Google Maps, or whatever there is`() {
        val spot = Spot(51.508, -0.1281, 12.0)
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        Directions.open(activity, spot)
        val maps = shadowOf(app).nextStartedActivity
        assertEquals("com.google.android.apps.maps", maps.`package`)
        assertEquals("https://www.google.com/maps/dir/?api=1&destination=51.508000,-0.128100&travelmode=walking", maps.dataString)

        shadowOf(app).checkActivities(true)
        val any = ComponentName("some.maps", "Map")
        shadowOf(app.packageManager).addActivityIfNotPresent(any)
        shadowOf(app.packageManager).addIntentFilterForActivity(any, IntentFilter(Intent.ACTION_VIEW).apply {
            addCategory(Intent.CATEGORY_DEFAULT)
            addDataScheme("geo")
        })
        Directions.open(activity, spot)
        assertEquals("geo:51.508000,-0.128100?q=51.508000,-0.128100", shadowOf(app).nextStartedActivity.dataString)
        assertFalse(AppState.lastLines(500).any { "51.508" in it.substringAfter(" ") })
    }

    @Test fun `the phone's own location reaches the parking, and only while it listens`() {
        shadowOf(app).grantPermissions(fine, coarse, always)
        val manager = app.getSystemService(LocationManager::class.java)
        shadowOf(manager).setLocationEnabled(true)
        shadowOf(manager).setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        val fixes = LinkedBlockingQueue<Fix>()
        val locator = PhoneLocator(app)
        fun place() = shadowOf(manager).simulateLocation(Location(LocationManager.GPS_PROVIDER).apply {
            latitude = 51.508; longitude = -0.1281; accuracy = 5f
            time = System.currentTimeMillis(); elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
        })
        locator.listen(30_000) { fixes += it }
        place()
        assertEquals(5.0, fixes.poll(5, TimeUnit.SECONDS)!!.accuracyM, 0.0)
        locator.stop()
        SystemClock.setCurrentTimeMillis(SystemClock.uptimeMillis() + 5_000)
        place()
        assertNull(fixes.poll(300, TimeUnit.MILLISECONDS))
    }

    @Test fun `values from an earlier run come back with their own time and tier`() {
        val car = Car.get(app)
        val ts = 1_798_473_700_000
        car.store.record(ts, listOf(Reading("fuel_pct", num = 60.0), Reading("fault_codes", text = "")))
        car.recall()
        val signals = JSONObject(AppState.toJson(ts + 86_400_000)).getJSONObject("signals")
        assertEquals("""slow $ts""", signals.getJSONObject("fuel_pct").run { "${getString("tier")} ${getLong("ts")}" })
        assertEquals("", signals.getJSONObject("fault_codes").getString("text"))
    }

    @Test fun `the fuel shows steady, also after the car is off, and every reading is stored`() {
        val store = Store.open(File.createTempFile("samples", ".db").also { it.delete(); it.deleteOnExit() }) {}
        val nowhere = object : Locator {
            override fun listen(forMs: Long, onFix: (Fix) -> Unit) {}
            override fun stop() {}
        }
        val recorder = Recorder(store, Parking(PhoneClock, nowhere, store.parking(), 0, null, store::save))
        val readings = listOf(30.0, 30.5, 22.0)
        for ((i, liters) in readings.withIndex()) recorder.readings(1_000L + i * 60_000, Tier.slow, listOf(Reading("fuel_l", num = liters)))
        assertEquals(readings, store.unconfirmed(10).filter { it.key == "fuel_l" }.map { it.num })
        assertEquals(30.0, JSONObject(AppState.toJson(121_000)).getJSONObject("signals").getJSONObject("fuel_l").getDouble("num"), 0.0)
        assertEquals(listOf(121_000L to Reading("fuel_l", num = 30.0)), store.lastValues())
        store.close()
    }

    @Test fun `the end of a session parks a standing car, and never one that was lost on the road`() {
        val store = Store.open(File.createTempFile("samples", ".db").also { it.delete(); it.deleteOnExit() }) {}
        val nowhere = object : Locator {
            override fun listen(forMs: Long, onFix: (Fix) -> Unit) {}
            override fun stop() {}
        }
        val parking = Parking(PhoneClock, nowhere, store.parking(), 0, null, store::save)
        fun session(vararg speeds: Int, end: (Recorder) -> Unit) = Recorder(store, parking).let { recorder ->
            recorder.live(false) // Every session starts like this.
            recorder.live(true)
            for (kmh in speeds) recorder.readings(1_000, Tier.fast, listOf(Reading("speed_kmh", num = kmh.toDouble())))
            end(recorder)
            recorder.closed(wasLost = true)
            parking.parked
        }
        assertNull(session(40, 40) {})
        assertNotNull(session(40, 0) { it.live(false) })
        assertNotNull(session(0) {})
        assertNull(session(0, 40) {})
        assertNotNull(session(40, 0) {})
        Recorder(store, parking).readings(2_000, Tier.slow, listOf(Reading("raw_7e0_2101", text = "00", isRaw = true), Reading("maf_g_s", num = 1.0)))
        val shown = JSONObject(AppState.toJson(2_000)).getJSONObject("signals")
        assertTrue("stored, and not shown", store.unconfirmed(100).any { it.key == "raw_7e0_2101" } && shown.has("maf_g_s") && !shown.has("raw_7e0_2101"))
        val all = JSONObject(AppState.toJson(2_000, withRaw = true)).getJSONObject("signals")
        assertEquals("00", all.getJSONObject("raw_7e0_2101").getString("text"))
        AppState.setLink(Phase.STOPPED)
        store.close()
    }
}
