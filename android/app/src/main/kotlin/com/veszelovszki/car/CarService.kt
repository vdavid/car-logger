package com.veszelovszki.car

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import com.veszelovszki.car.core.Capture
import com.veszelovszki.car.core.PhoneClock
import com.veszelovszki.car.core.Poller
import com.veszelovszki.car.core.RetryPace
import com.veszelovszki.car.core.Tier
import com.veszelovszki.car.core.UploadLoop
import com.veszelovszki.car.elm.AdapterQuirks
import com.veszelovszki.car.elm.ElmEvent
import com.veszelovszki.car.elm.ElmSession
import java.io.File
import java.io.IOException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Finds the adapter, reads the car for as long as it's on, and then stops itself. It gives up five minutes after the last
 * reason for hope, so it costs nothing while the car is away. [StartReceiver] starts it again.
 */
class CarService : Service() {
    private val connector by lazy { AdapterConnector(this) }
    private val journal by lazy { Journal(File(filesDir, "elm.jsonl")) }
    private val main = Handler(Looper.getMainLooper())
    private val retryNow = Semaphore(0)
    private var debugServer: DebugServer? = null

    /** The adapter's, by its address. */
    private var quirks = "" to AdapterQuirks()
    private var wakeLock: PowerManager.WakeLock? = null
    private var lastStartId = 0
    private var destroyed = false

    @Volatile private var worker: Thread? = null
    @Volatile private var uploads: UploadLoop? = null
    @Volatile private var recorder: Recorder? = null
    @Volatile private var stopAsked = false
    @Volatile private var hopeUntil = 0L

    /** Whatever the worker is at gets dropped, and it begins again at once. Set ahead of closing the connection. */
    @Volatile private var startOver = false

    /** Set once the car has answered, so a search that finds nothing costs no fetch. */
    @Volatile private var drove: Car? = null

    private val bluetoothEvents = object : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(context: Context, intent: Intent) {
            val relevant = when (intent.action) {
                BluetoothAdapter.ACTION_STATE_CHANGED ->
                    (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1) == BluetoothAdapter.STATE_ON).also { if (it) hope() }
                else -> AdapterConnector.isAdapter(
                    context,
                    intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)?.name,
                )
            }
            if (relevant) retryNow.release()
        }
    }

    private val networkEvents = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            uploads?.now()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        Settings.load(this)
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
            addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED)
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        // Exported because the Bluetooth stack isn't the system UID. Only the system can send these actions.
        registerReceiver(bluetoothEvents, filter, RECEIVER_EXPORTED)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkEvents)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStartId = startId
        if (intent?.action == STOP) {
            stopAsked = true
            retryNow.release()
            // A session gets to finish its last readings. A connection attempt just ends.
            if (AppState.session == null) connector.close()
            if (worker == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        if (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            AppState.setLink(Phase.NO_PERMISSION)
            stopSelf(startId)
            return START_NOT_STICKY
        }
        try {
            startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } catch (e: RuntimeException) { // Android can refuse a restart from the background.
            AppState.setLink(Phase.STOPPED, "Android didn't let the app run in the background. Open it again when you drive.")
            AppState.log("Refused: ${e.message}")
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (intent?.action == RECONNECT) {
            reconnect()
            return START_STICKY
        }
        stopAsked = false
        hope()
        retryNow.release()
        if (worker == null) work()
        return START_STICKY
    }

    /**
     * A new Bluetooth connection and a reset adapter, right now. On the main thread. There's only ever one worker, and a second tap changes nothing
     * until something came of the first. Returns whether it began.
     */
    private fun reconnect(): Boolean {
        if (destroyed || AppState.reconnecting && !stopAsked) return false
        AppState.log("Reconnecting: someone asked for it")
        stopAsked = false
        hope()
        AppState.reconnect()
        startOver = true
        if (worker == null) work()
        else {
            connector.close()
            retryNow.release()
        }
        return true
    }

    override fun onDestroy() {
        destroyed = true
        isRunning = false
        stopAsked = true
        unregisterReceiver(bluetoothEvents)
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkEvents)
        worker?.interrupt()
        connector.close()
        uploads?.close()
        AppState.capture = null
        debugServer?.close()
        releaseWakeLock()
        if (AppState.link.phase !in setOf(Phase.STOPPED, Phase.NO_PERMISSION)) AppState.setLink(Phase.STOPPED)
        super.onDestroy()
    }

    private fun hope() {
        hopeUntil = PhoneClock.mono() + HOPE_MS
    }

    private fun work() {
        // Without it, the phone sleeps between two questions once the screen is off. The service never outlives its use.
        @SuppressLint("WakelockTimeout")
        if (wakeLock == null) {
            wakeLock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "car:polling").also { it.acquire() }
        }
        if (debugServer == null && BuildConfig.DEBUG_TOKEN.isNotEmpty()) debugServer = DebugServer(BuildConfig.DEBUG_TOKEN, journal) { main.post { reconnect() } }.also { it.start() }
        worker = thread(name = "adapter") {
            val ending = try {
                val car = Car.get(this)
                if (uploads == null) uploads = UploadLoop(car.store, car.uploader)
                // One for the whole life of the service, so it remembers its trouble across reconnects.
                if (AppState.capture == null) {
                    AppState.capture = Capture(
                        car.captures, PhoneClock, isOn = { Settings.learnDoors }, note = AppState::log,
                        isMoving = AppState::isMoving, onReadings = { ts, readings -> recorder?.readings(ts, Tier.slow, readings) },
                    )
                }
                connectLoop(car)
            } catch (_: InterruptedException) {
                null // onDestroy
            } catch (e: RuntimeException) {
                AppState.log("Stopped by a bug: ${e.stackTraceToString()}")
                "Something in the app broke. The text log says what."
            }
            if (ending != null) main.post { finish(ending) }
        }
    }

    /** On the main thread, like every start, so a start that came in meanwhile isn't lost. */
    private fun finish(ending: String) {
        if (destroyed) return
        worker = null
        if (startOver && !stopAsked) return work() // Someone asked while it was ending.
        AppState.setLink(Phase.STOPPED, ending)
        if (!stopSelfResult(lastStartId)) return work()
        UploadJob.schedule(this)
        drove?.let { CrmJob.schedule(this, it) }
    }

    /** Returns why it ended, in words for the user. */
    private fun connectLoop(car: Car): String {
        val pace = RetryPace()
        while (true) {
            var badSetup = false
            startOver = false
            try {
                val end = runSession(car, pace::ready)
                if (!startOver) when (end) {
                    Poller.End.STOPPED -> return DISCONNECTED
                    Poller.End.CAR_ASLEEP -> return "The car is off."
                    Poller.End.NO_DATA -> return "The car was on, but its data didn't come through."
                    Poller.End.ADAPTER_GONE -> AppState.setLink(Phase.CONNECTING, "The adapter stopped answering.")
                }
            } catch (e: LinkFailure) {
                AppState.log(e.message.orEmpty())
                if (!startOver) AppState.setLink(e.phase, e.detail)
            } catch (e: IOException) {
                badSetup = true
                if (!startOver) AppState.setLink(Phase.CONNECTING, "The adapter answered something odd.")
                AppState.log("Setup failed: ${e.message}")
            } catch (e: RuntimeException) {
                if (!startOver) AppState.setLink(Phase.CONNECTING, "Something in the app broke. The text log says what.")
                AppState.log(e.stackTraceToString())
            }
            if (stopAsked) return DISCONNECTED
            if (startOver) {
                pace.ready()
                continue
            }
            AppState.reconnected()
            // Our own attempt also raises ACL_CONNECTED. Forget those, or a failing adapter gets hammered.
            retryNow.drainPermits()
            val hopeMs = if (MainActivity.isVisible) Long.MAX_VALUE else maxOf(0, hopeUntil - PhoneClock.mono())
            // A tap right before that line lost its permit, and still doesn't wait.
            if (!startOver) retryNow.tryAcquire(minOf(if (badSetup) pace.afterBadSetup() else pace.afterNoConnection(), hopeMs), TimeUnit.MILLISECONDS)
            if (stopAsked) return DISCONNECTED
            if (startOver) {
                pace.ready()
                continue
            }
            if (PhoneClock.mono() >= hopeUntil && !MainActivity.isVisible) {
                // Keep a reason the user can act on. Otherwise the car is simply away.
                return when (AppState.link.phase) {
                    Phase.BLUETOOTH_OFF -> "Bluetooth is off."
                    Phase.NOT_PAIRED -> "The adapter isn't paired with this phone."
                    else -> "The car isn't nearby."
                }
            }
        }
    }

    private fun runSession(car: Car, onReady: () -> Unit): Poller.End {
        if (AppState.link.phase != Phase.CONNECTING) AppState.setLink(Phase.CONNECTING)
        val recorder = Recorder(car.store, car.parking, car.steady).also { recorder = it }
        var wasLost = true
        try {
            val socket = connector.connect()
            val address = socket.remoteDevice.address.orEmpty()
            if (quirks.first != address) quirks = address to AdapterQuirks()
            ElmSession(socket.inputStream, socket.outputStream, subAddresses = car.catalog.subAddresses, plain = car.catalog.plain, quirks = quirks.second, onEvent = ::record).use { session ->
                AppState.setLink(Phase.CONNECTING, "Found the adapter, getting it ready.")
                val adapter = session.initialize()
                AppState.log("Adapter: $adapter")
                if (!session.takesSpaces) AppState.log("The adapter can't take spaces ahead of a request. So only the few get asked that stay harmless if their beginning gets lost.")
                // Only now it's surely an adapter, and not some headphones with a similar name.
                if (car.met(address)) AppState.capture?.startOver()
                AppState.adapter = adapter
                AppState.session = session
                VehicleWatch.found(this)
                onReady()
                uploads?.now()
                return Poller(
                    session, car.catalog, PhoneClock, recorder, AppState.capture, car.candidates, car.tuner, splits = car.splits, voltage = car.voltage, discovery = car.discovery,
                    showing = { if (MainActivity.isVisible) AppState.showing else emptyMap() },
                )
                    .run(stop = { stopAsked }, watching = { MainActivity.isVisible })
                    .also { wasLost = it == Poller.End.ADAPTER_GONE }
            }
        } finally {
            AppState.session = null
            AppState.adapter = null
            connector.close()
            recorder.closed(wasLost)
            if (recorder.wasLive) {
                hope()
                drove = car
            }
        }
    }

    /** The journal gets everything. The text log skips the poller's own traffic, which would push out all the rest. */
    private fun record(event: ElmEvent) {
        journal.append(event)
        if (Thread.currentThread() === worker) return
        AppState.log(
            when (event) {
                is ElmEvent.Request -> "> ${event.command}"
                is ElmEvent.Response ->
                    "< ${event.reply.lines.joinToString(" | ")}${if (event.reply.timedOut) " (timed out)" else ""}"
                is ElmEvent.Refused -> "Refused ${event.command}: ${event.reason}"
            },
        )
    }

    private fun releaseWakeLock() {
        wakeLock?.release()
        wakeLock = null
    }

    private fun notification(): Notification {
        // Listening is no news, so it puts no dot on the app's icon. An existing channel can't lose its dot, hence a new one.
        val channel = NotificationChannel("listening", "Car connection", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) }
        getSystemService(NotificationManager::class.java).apply {
            createNotificationChannel(channel)
            deleteNotificationChannel("car")
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, channel.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Listening to the car")
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    companion object {
        private const val DISCONNECTED = "You stopped it."
        private const val STOP = "com.veszelovszki.car.STOP"
        private const val RECONNECT = "com.veszelovszki.car.RECONNECT"
        private const val HOPE_MS = 5 * 60_000L

        @Volatile var isRunning = false
            private set

        /** Returns whether Android allowed it. */
        fun start(context: Context, why: String): Boolean = start(context, why, null)

        /** From scratch, whether it runs or not. */
        fun reconnect(context: Context): Boolean = start(context, "Reconnect was tapped", RECONNECT)

        private fun start(context: Context, why: String, action: String?): Boolean {
            AppState.log("Starting: $why")
            return try {
                context.startForegroundService(Intent(context, CarService::class.java).setAction(action))
                true
            } catch (e: IllegalStateException) { // ForegroundServiceStartNotAllowedException is one.
                AppState.log("Android refused a background start: ${e.message}")
                false
            }
        }

        /** Reads the slow values once more, then lets the adapter go. */
        fun stop(context: Context) {
            if (isRunning) context.startService(Intent(context, CarService::class.java).setAction(STOP))
        }
    }
}
