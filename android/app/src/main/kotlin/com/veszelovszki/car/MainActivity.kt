package com.veszelovszki.car

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings as AndroidSettings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.webkit.WebViewAssetLoader
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.SignalInfo
import com.veszelovszki.car.core.Tile
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayInputStream
import kotlin.concurrent.thread

/** Shows the UI from the APK, and passes state in and the page's few wishes out. */
class MainActivity : Activity() {
    private var web: WebView? = null
    private val handler = Handler(Looper.getMainLooper())
    private var pageReady = false
    private var pushedVersion = -1L
    private var pushedAt = 0L
    private var pushedTrips: String? = null
    private var tripsAt = 0L
    private var pushedCrm: String? = null
    private var pushedInfo = false
    private var pushedAttention: String? = null
    private var pushedTicks = false
    private val ticks by lazy { GuideTicks(this) }

    /** A tap on the maintenance notification, until the page can follow it. */
    private var opensService = false

    /** The page shows All readings, which takes more than the other screens. */
    private var readingsOpen = false

    /** One of the pages behind Service's battery and fault code rows is open. */
    private var historyOpen = false
    private var healthOpen = false
    private val showHistory = object : Runnable {
        override fun run() {
            if (!historyOpen || !isVisible) return
            sendHistory(isRefreshed = false)
            handler.postDelayed(this, HISTORY_EVERY_MS)
        }
    }

    /** Set by the page's own disconnect button, so coming back to the app doesn't undo it. */
    private var disconnected = false

    /** Registered only while the settings are open. Otherwise Back leaves the app, as usual. */
    private val closeSettings = OnBackInvokedCallback { web?.evaluateJavascript("window.car?.back()", null) }
    private var settingsOpen = false

    /** The app's own explanation before one of Android's questions. */
    private var question: AlertDialog? = null
    private var requestedAt = 0L

    private val push = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            // Nothing asks for a tap on the road. The settings still have it.
            if (AppState.link.phase == Phase.LIVE) question?.dismiss()
            // Once a second even without news, since the page judges ages by the phone's clock.
            if (pageReady && (AppState.version != pushedVersion || now - pushedAt >= 1_000)) {
                pushedVersion = AppState.version
                pushedAt = now
                val state = AppState.toJson(System.currentTimeMillis(), withSpot = true, withRaw = readingsOpen)
                web?.evaluateJavascript("window.car?.receive(${state})", null)
            }
            // A running trip changes all the time, and nobody watches it that closely.
            if (pageReady && (pushedTrips == null || now - tripsAt >= TRIPS_EVERY_MS)) {
                tripsAt = now
                val trips = AppState.tripsJson(System.currentTimeMillis())
                if (trips != null && trips != pushedTrips) {
                    pushedTrips = trips
                    web?.evaluateJavascript("window.car?.receiveTrips?.($trips)", null)
                }
            }
            // Before the CRM's copy, or a snoozed task would be colored for a moment. Snoozes also run out by themselves.
            val attention = if (pageReady) AppState.maintenance?.attention(System.currentTimeMillis())?.json() else null
            if (attention != null && attention != pushedAttention) {
                pushedAttention = attention
                web?.evaluateJavascript("window.car?.receiveAttention?.($attention)", null)
            }
            // Once, since the page is the only one that changes them.
            if (pageReady && !pushedTicks) {
                pushedTicks = true
                web?.evaluateJavascript("window.car?.receiveProgress?.(${ticks.json()})", null)
            }
            if (pageReady && opensService) {
                opensService = false
                web?.evaluateJavascript("window.car?.openService?.()", null)
            }
            // The catalog is there once the store is open, and never changes.
            val catalog = AppState.catalog
            if (pageReady && !pushedInfo && catalog != null) {
                pushedInfo = true
                web?.evaluateJavascript("window.car?.receiveSignalInfo?.(${SignalInfo.json(catalog)})", null)
            }
            val crm = AppState.crm?.page
            if (pageReady && crm != null && crm !== pushedCrm) {
                pushedCrm = crm
                web?.evaluateJavascript("window.car?.receiveCrm?.($crm)", null)
            }
            handler.postDelayed(this, PUSH_EVERY_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Settings.load(this)
        // Android starts a closed app from its history with the old tap still in it.
        val isOldTap = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !isOldTap) follow(intent)
        showPage()
        if (!canConnect()) {
            AppState.setLink(Phase.NO_PERMISSION)
            askPermission()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        follow(intent)
    }

    private fun follow(intent: Intent) {
        if (intent.action == OPEN_SERVICE) opensService = true
    }

    override fun onStart() {
        super.onStart()
        isVisible = true
        // Also without a service, the page gets the last known odometer and the upload's state.
        thread(name = "open") {
            try {
                Car.get(this).refreshCrm(CrmCopy.FRESH_MS)
            } catch (e: RuntimeException) {
                AppState.log("Couldn't open the stored readings: $e")
            }
        }
        if (canConnect() && !disconnected) connect()
        VehicleWatch.register(this)
        AppState.location = LocationAccess.of(this)
        lookAtDot()
        listPaired() // Someone may come back from pairing one.
        handler.postDelayed(askQuestions, ASK_AFTER_MS)
        web?.onResume()
        handler.post(push)
        if (historyOpen) handler.postDelayed(showHistory, HISTORY_EVERY_MS)
        if (healthOpen) sendHealth()
    }

    override fun onStop() {
        isVisible = false
        // Nobody taps now, so the car's usual questions go on. What it found is on the disk already.
        AppState.discovery?.leave()
        handler.removeCallbacks(push)
        handler.removeCallbacks(askQuestions)
        handler.removeCallbacks(showHistory)
        web?.onPause()
        super.onStop()
    }

    override fun onDestroy() {
        question?.dismiss()
        web?.destroy()
        web = null
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showPage() {
        pageReady = false
        catchBack(false)
        val folder = if (assets.list("ui").orEmpty().contains("index.html")) "ui" else "plain"
        val files = WebViewAssetLoader.AssetsPathHandler(this)
        val loader = WebViewAssetLoader.Builder().addPathHandler("/") { path -> files.handle("$folder/$path") }.build()
        val page = WebView(this)
        page.setBackgroundColor(Color.BLACK)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        page.addJavascriptInterface(Bridge(), "CarNative")
        page.webViewClient = object : WebViewClient() {
            /** Answers everything itself, so the page never reaches the network. The map's tiles come from [mapTile]. */
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
                mapTile(request.url) ?: loader.shouldInterceptRequest(request.url)?.takeIf { it.data != null }
                    ?: WebResourceResponse("text/plain", "utf-8", 404, "Not in the app", emptyMap(), ByteArrayInputStream(ByteArray(0)))

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            /** Unhandled, this takes the whole process with it, and the car's readings too. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                AppState.log("The page's process ended (crashed: ${detail.didCrash()}), loading it again")
                view.destroy()
                web = null
                catchBack(false)
                handler.postDelayed({ if (!isDestroyed) showPage() }, 1_000)
                return true
            }
        }
        web = page
        setContentView(page)
        page.loadUrl(PAGE)
    }

    /** Only around the car, and only while someone looks: the tile server's rules forbid anything else. */
    private fun mapTile(url: Uri): WebResourceResponse? {
        val tile = Tile.parse(url.path)?.takeIf { url.host == WebViewAssetLoader.DEFAULT_DOMAIN } ?: return null
        val spot = AppState.parking?.parked?.spot
        if (!isVisible || spot == null || !tile.isAround(spot)) return null
        return AppState.tiles?.get(tile)?.let { WebResourceResponse("image/png", null, ByteArrayInputStream(it)) }
    }

    /** Exactly the methods in docs/architecture.md. They arrive on the WebView's own thread. */
    private inner class Bridge {
        @JavascriptInterface fun ready() = runOnUiThread {
            pageReady = true
            AppState.discovery?.run { isShown = false; leave() }
            pushedVersion = -1
            pushedTrips = null
            pushedCrm = null
            pushedInfo = false
            pushedAttention = null
            pushedTicks = false
            readingsOpen = false
            historyOpen = false
            healthOpen = false
            AppState.show("{}")
        }

        /** What's on the open screen, and how old it may get: see [AppState.showing]. */
        @JavascriptInterface fun showing(wishes: String) = runOnUiThread { AppState.show(wishes) } // After [ready], which forgets the last one.

        @JavascriptInterface fun connect() = runOnUiThread { if (canConnect()) this@MainActivity.connect() else askPermission() }

        /** From scratch, also while something is under way. */
        @JavascriptInterface fun reconnect() = runOnUiThread {
            if (canConnect()) {
                disconnected = false
                CarService.reconnect(this@MainActivity)
            } else askPermission()
        }

        @JavascriptInterface fun disconnect() = runOnUiThread {
            disconnected = true
            CarService.stop(this@MainActivity)
        }

        @JavascriptInterface fun openBluetoothSettings() = runOnUiThread {
            startActivity(Intent(AndroidSettings.ACTION_BLUETOOTH_SETTINGS))
        }

        @JavascriptInterface fun setKeepScreenOn(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        @JavascriptInterface fun saveSetting(name: String, on: Boolean) {
            Settings.save(this@MainActivity, name, on)
            if (name == "iconDot") maintenance { update() }
        }

        /** By the task's ID in the CRM's copy. */
        @JavascriptInterface fun snooze(id: String) = maintenance { snooze(id) }

        @JavascriptInterface fun unsnooze(id: String) = maintenance { unsnooze(id) }

        /** How far a maintenance guide is, by the task's ID. This is the WebView's own thread, so waiting for the disk is fine. */
        @JavascriptInterface fun saveProgress(id: String, progress: String) = ticks.save(id, progress)

        @JavascriptInterface fun fixIconDot() = runOnUiThread { this@MainActivity.fixIconDot() }

        /** Whatever was typed: [AdapterName] makes a name of it. */
        @JavascriptInterface fun saveAdapterName(name: String) = runOnUiThread { this@MainActivity.saveAdapterName(name) }

        @JavascriptInterface fun settingsOpen(open: Boolean) = runOnUiThread {
            catchBack(open)
            listPaired()
        }

        @JavascriptInterface fun readingsOpen(open: Boolean) = runOnUiThread {
            readingsOpen = open
            pushedVersion = -1
        }

        /** What's on the phone goes to the page at once, and again when the server answered. */
        @JavascriptInterface fun historyOpen(open: Boolean) = runOnUiThread {
            historyOpen = open
            handler.removeCallbacks(showHistory)
            if (open) {
                sendHistory(isRefreshed = true)
                handler.postDelayed(showHistory, HISTORY_EVERY_MS)
            }
        }

        /** Service, or its Health page, is open. The facts change only with an upload, so once is enough. */
        @JavascriptInterface fun healthOpen(open: Boolean) = runOnUiThread {
            healthOpen = open
            if (open) sendHealth()
        }

        /** Discovery mode's page: [Discovery]. One method, so the mode is easy to take out. [json] has what the action needs. */
        @JavascriptInterface fun discovery(action: String, json: String) {
            val discovery = AppState.discovery ?: return
            val more = try { JSONObject(json.ifEmpty { "{}" }) } catch (_: JSONException) { return }
            when (action) {
                "open" -> discovery.isShown = true
                "close" -> { discovery.leave(); discovery.isShown = false }
                "start" -> if (AppState.link.phase == Phase.LIVE) discovery.start()
                "stop" -> discovery.leave()
                "choose" -> discovery.choose(more.optString("id"), more.optString("title"), more.optInt("steps", 1), more.optLong("ms"), more.optBoolean("wide"))
                "now" -> discovery.now()
                "skip" -> discovery.skip()
                "drop" -> discovery.drop()
                "other" -> discovery.other(more.optString("text"))
                "reset" -> discovery.reset()
            }
            AppState.touch()
        }

        @JavascriptInterface fun sendNow() = this@MainActivity.sendNow()

        @JavascriptInterface fun fixAutoStart() = runOnUiThread { this@MainActivity.fixAutoStart() }

        @JavascriptInterface fun fixLocation() = runOnUiThread { this@MainActivity.fixLocation() }

        /** The page can't choose where to. */
        @JavascriptInterface fun openDirections() = runOnUiThread {
            AppState.parking?.parked?.spot?.let { Directions.open(this@MainActivity, it) }
        }

        @JavascriptInterface fun openMapCredit() = runOnUiThread { Links.open(this@MainActivity, Links.MAP_CREDIT) }

        /** Only what [Links] allows. */
        @JavascriptInterface fun openLink(address: String) = runOnUiThread { Links.open(this@MainActivity, address) }

        @JavascriptInterface fun openLog() = runOnUiThread {
            startActivity(Intent(this@MainActivity, LogActivity::class.java))
        }
    }

    /** Not on the main thread, since opening the car touches the disk. */
    private fun maintenance(block: MaintenanceWatch.() -> Unit) {
        thread(name = "maintenance") {
            try {
                Car.get(this).maintenance.block()
            } catch (e: RuntimeException) {
                AppState.log("Maintenance: ${e.javaClass.simpleName}")
            }
        }
    }

    /** Reads the database and maybe asks the server, so on a thread of its own. */
    private fun sendHistory(isRefreshed: Boolean) {
        thread(name = "history") {
            try {
                val history = Car.get(this).history
                fun send(json: String) = runOnUiThread { if (historyOpen) web?.evaluateJavascript("window.car?.receiveHistory?.($json)", null) }
                send(history.page())
                if (isRefreshed && history.refresh()) send(history.page())
            } catch (e: Exception) { // Also a database or JSON error: the page then keeps what it has.
                AppState.log("History: ${e.javaClass.simpleName}")
            }
        }
    }

    /** Like [sendHistory]: what's on the phone at once, and again when the server answered. */
    private fun sendHealth() {
        thread(name = "health") {
            try {
                val health = Car.get(this).health
                fun send(json: String) = runOnUiThread { if (healthOpen) web?.evaluateJavascript("window.car?.receiveHealth?.($json)", null) }
                send(health.page())
                if (health.refresh()) send(health.page())
            } catch (e: Exception) {
                AppState.log("Health: ${e.javaClass.simpleName}")
            }
        }
    }

    private fun saveAdapterName(name: String) {
        if (!Settings.saveAdapterName(this, name)) return
        AppState.log("The settings name another adapter")
        AdapterLink.askAgain()
        handler.removeCallbacks(askQuestions)
        handler.postDelayed(askQuestions, ASK_AFTER_MS)
        if (canConnect() && !disconnected) CarService.reconnect(this)
    }

    private fun listPaired() {
        AppState.pairedDevices = if (settingsOpen && canConnect()) AdapterConnector.paired(this) else null
        AppState.touch()
    }

    private fun lookAtDot() {
        val before = AppState.canShowDot
        AppState.canShowDot = MaintenanceWatch.canShowDot(this)
        AppState.touch()
        // Android drops what's posted without the permission, so it has to be posted again.
        if (before == false && AppState.canShowDot == true) maintenance { update() }
    }

    private fun fixIconDot() {
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) openNotificationSettings()
        else request(arrayOf(Manifest.permission.POST_NOTIFICATIONS), FIX_ICON_DOT)
    }

    private fun openNotificationSettings() = startActivity(
        Intent(AndroidSettings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(AndroidSettings.EXTRA_APP_PACKAGE, packageName),
    )

    private fun catchBack(open: Boolean) {
        if (open == settingsOpen) return
        settingsOpen = open
        if (open) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, closeSettings)
        else onBackInvokedDispatcher.unregisterOnBackInvokedCallback(closeSettings)
    }

    private fun sendNow() {
        thread(name = "send-now") {
            try {
                val uploader = Car.get(this).uploader
                if (!uploader.isSending) uploader.sendAll()
            } catch (e: RuntimeException) {
                AppState.log("Send now: $e")
            }
        }
    }

    private fun fixAutoStart() {
        if (VehicleWatch.isAllowed(this)) return VehicleWatch.register(this)
        // Asked here, so there's no need for the question that comes by itself.
        getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean(ASKED_ACTIVITY, true).apply()
        requestPermissions(arrayOf(Manifest.permission.ACTIVITY_RECOGNITION), FIX_ACTIVITY)
    }

    private fun connect() {
        disconnected = false
        CarService.start(this, "the app is open")
    }

    /**
     * The one-time questions, one at a time. They wait until the adapter had time to connect, since only then "not live"
     * means that nobody's driving.
     */
    private val askQuestions = Runnable {
        if (!canConnect() || AppState.mayBeDriving()) return@Runnable
        if (!AdapterLink.askOnce(this) && !askAboutVehicles()) askAboutLocation()
    }

    private fun askAboutVehicles(): Boolean {
        val prefs = getSharedPreferences("app", MODE_PRIVATE)
        if (VehicleWatch.isAllowed(this) || prefs.getBoolean(ASKED_ACTIVITY, false)) return false
        prefs.edit().putBoolean(ASKED_ACTIVITY, true).apply()
        question = AlertDialog.Builder(this)
            .setTitle("Start by itself when you drive?")
            .setMessage(
                "Android can tell the app when you're in a vehicle, and then it looks for the car for five minutes. " +
                    "It calls this “physical activity”. Without it, open the app when you drive.",
            )
            .setPositiveButton("Continue") { _, _ ->
                requestPermissions(arrayOf(Manifest.permission.ACTIVITY_RECOGNITION), ASK_ACTIVITY)
            }
            .setNegativeButton("Not now", null)
            .show()
        return true
    }

    /** Android wants two steps: the location at all, and then "all the time", on a page of its settings. */
    private fun askAboutLocation() {
        val prefs = getSharedPreferences("app", MODE_PRIVATE)
        if (LocationAccess.of(this) != LocationAccess.NO_PERMISSION || prefs.getBoolean(ASKED_LOCATION, false)) return
        prefs.edit().putBoolean(ASKED_LOCATION, true).apply()
        question = AlertDialog.Builder(this)
            .setTitle("Remember where the car is parked?")
            .setMessage(
                "The app can note the phone’s location at the end of a drive, and show the spot on a small map. It only looks when " +
                    "the car slows down or stops.\n\nThe spot stays on this phone. The map around it comes from OpenStreetMap.",
            )
            .setPositiveButton("Continue") { _, _ -> request(PLACE, ASK_LOCATION) }
            .setNegativeButton("Not now", null)
            .show()
    }

    private fun askForAlways() {
        val always = packageManager.backgroundPermissionOptionLabel
        question = AlertDialog.Builder(this)
            .setTitle("One more step")
            .setMessage("Most drives end with the app closed. So on the next page, pick “$always”.")
            .setPositiveButton("Continue") { _, _ ->
                request(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), ASK_ALWAYS)
            }
            .setNegativeButton("Not now", null)
            .show()
    }

    private fun fixLocation() {
        getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean(ASKED_LOCATION, true).apply()
        when (LocationAccess.of(this)) {
            LocationAccess.NO_PERMISSION, LocationAccess.NOT_PRECISE -> request(PLACE, ASK_LOCATION)
            LocationAccess.NOT_ALWAYS -> askForAlways()
            LocationAccess.OFF -> startActivity(Intent(AndroidSettings.ACTION_LOCATION_SOURCE_SETTINGS))
            LocationAccess.ON -> AppState.location = LocationAccess.ON
        }
    }

    private fun request(permissions: Array<String>, code: Int) {
        requestedAt = SystemClock.elapsedRealtime()
        requestPermissions(permissions, code)
    }

    private fun locationAnswered(requestCode: Int) {
        val access = LocationAccess.of(this)
        AppState.location = access
        AppState.log("Location: ${access.word}")
        when {
            access == LocationAccess.ON || access == LocationAccess.OFF || AppState.link.phase == Phase.LIVE -> {}
            access == LocationAccess.NOT_ALWAYS && requestCode == ASK_LOCATION -> askForAlways()
            // An answer this fast is Android's own: after two refusals it stops asking, and only its settings page helps.
            SystemClock.elapsedRealtime() - requestedAt < NOBODY_ASKED_MS -> openAppSettings()
        }
    }

    @Deprecated("The replacement needs a library")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (!AppState.mayBeDriving() && !askAboutVehicles()) askAboutLocation()
    }

    private fun canConnect() =
        checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun askPermission() = requestPermissions(
        arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.POST_NOTIFICATIONS), 1,
    )

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == ASK_ACTIVITY || requestCode == FIX_ACTIVITY) {
            val allowed = VehicleWatch.isAllowed(this)
            AppState.log("Noticing vehicles is ${if (allowed) "allowed" else "refused"}")
            VehicleWatch.register(this)
            if (requestCode == FIX_ACTIVITY && !allowed && grantResults.isNotEmpty() &&
                !shouldShowRequestPermissionRationale(Manifest.permission.ACTIVITY_RECOGNITION)
            ) openAppSettings()
            return
        }
        if (requestCode == ASK_LOCATION || requestCode == ASK_ALWAYS) {
            if (grantResults.isNotEmpty()) locationAnswered(requestCode)
            return
        }
        if (requestCode == FIX_ICON_DOT) {
            lookAtDot()
            // As with the location: this fast, nobody was asked.
            if (AppState.canShowDot == false && grantResults.isNotEmpty() && SystemClock.elapsedRealtime() - requestedAt < NOBODY_ASKED_MS) {
                openNotificationSettings()
            }
            return
        }
        lookAtDot()
        if (canConnect()) return connect()
        AppState.setLink(Phase.NO_PERMISSION)
        // After two refusals Android stops asking, and only its settings page helps.
        if (grantResults.isNotEmpty() && !shouldShowRequestPermissionRationale(Manifest.permission.BLUETOOTH_CONNECT)) {
            openAppSettings()
        }
    }

    private fun openAppSettings() =
        startActivity(Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))

    companion object {
        /** What a tap on the maintenance notification says. */
        const val OPEN_SERVICE = "com.veszelovszki.car.OPEN_SERVICE"
        private const val PAGE = "https://${WebViewAssetLoader.DEFAULT_DOMAIN}/index.html"
        private const val ASK_ACTIVITY = 3
        private const val FIX_ACTIVITY = 4
        private const val ASK_LOCATION = 5
        private const val ASK_ALWAYS = 6
        private const val FIX_ICON_DOT = 7
        private const val NOBODY_ASKED_MS = 400L
        private val PLACE = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        private const val ASKED_LOCATION = "asked_about_location"
        private const val ASKED_ACTIVITY = "asked_about_vehicles"
        private const val ASK_AFTER_MS = 15_000L
        private const val PUSH_EVERY_MS = 200L
        private const val HISTORY_EVERY_MS = 30_000L
        private const val TRIPS_EVERY_MS = 5_000L

        @Volatile var isVisible = false
            private set
    }
}
