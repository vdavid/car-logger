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
import android.os.IBinder
import com.veszelovszki.car.elm.ElmEvent
import com.veszelovszki.car.elm.ElmSession
import java.io.File
import java.io.IOException
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Keeps a session with the adapter alive for as long as the app is on. */
class CarService : Service() {
    private val connector by lazy { AdapterConnector(this) }
    private val journal by lazy { Journal(File(filesDir, "elm.jsonl")) }
    private val retryNow = Semaphore(0)
    private var debugServer: DebugServer? = null
    private var worker: Thread? = null
    @Volatile private var stopping = false

    private val bluetoothEvents = object : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(context: Context, intent: Intent) {
            val relevant = when (intent.action) {
                BluetoothAdapter.ACTION_STATE_CHANGED ->
                    intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1) == BluetoothAdapter.STATE_ON
                else -> intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
                    ?.name == AdapterConnector.DEVICE_NAME
            }
            if (relevant) retryNow.release()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (worker != null) return START_STICKY
        if (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            AppState.setStatus("Needs the Nearby devices permission")
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } catch (e: RuntimeException) { // Android can refuse a restart from the background.
            AppState.setStatus("Android refused the service, open the app again: ${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
            addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED)
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        // Exported because the Bluetooth stack isn't the system UID. Only the system can send these actions.
        registerReceiver(bluetoothEvents, filter, RECEIVER_EXPORTED)
        debugServer = DebugServer(BuildConfig.DEBUG_TOKEN).also { it.start() }
        worker = thread(name = "adapter") { connectLoop() }
        return START_STICKY
    }

    override fun onDestroy() {
        stopping = true
        if (worker != null) unregisterReceiver(bluetoothEvents)
        worker?.interrupt()
        connector.close()
        debugServer?.close()
        AppState.setStatus("Stopped")
        super.onDestroy()
    }

    private fun connectLoop() {
        var backoffSeconds = MIN_BACKOFF_SECONDS
        try {
            while (!stopping) {
                val connectedAt = System.nanoTime()
                try {
                    runSession { backoffSeconds = MIN_BACKOFF_SECONDS }
                    AppState.setStatus("Adapter disconnected")
                } catch (e: IOException) {
                    AppState.setStatus(e.message ?: "Connection failed")
                }
                if (stopping) return
                AppState.log("Retrying in $backoffSeconds s, tried for ${(System.nanoTime() - connectedAt) / 1_000_000_000} s")
                // Our own attempt also raises ACL_CONNECTED. Forget those, or a failing adapter gets hammered.
                retryNow.drainPermits()
                retryNow.tryAcquire(backoffSeconds, TimeUnit.SECONDS)
                backoffSeconds = (backoffSeconds * 2).coerceAtMost(MAX_BACKOFF_SECONDS)
            }
        } catch (_: InterruptedException) {
            // onDestroy
        }
    }

    /** Returns when the adapter disconnects. */
    private fun runSession(onReady: () -> Unit) {
        AppState.setStatus("Connecting to \"${AdapterConnector.DEVICE_NAME}\"")
        try {
            val socket = connector.connect()
            ElmSession(socket.inputStream, socket.outputStream, onEvent = ::record).use { session ->
                AppState.setStatus("Connected, setting up the adapter")
                val adapter = session.initialize()
                AppState.adapter = adapter
                AppState.session = session
                AppState.setStatus("Ready: $adapter")
                onReady()
                session.awaitClosed()
            }
        } finally {
            AppState.session = null
            AppState.adapter = null
            connector.close()
        }
    }

    private fun record(event: ElmEvent) {
        journal.append(event)
        AppState.log(
            when (event) {
                is ElmEvent.Request -> "> ${event.command}"
                is ElmEvent.Response ->
                    "< ${event.reply.lines.joinToString(" | ")}${if (event.reply.timedOut) " (timed out)" else ""}"
                is ElmEvent.Refused -> "Refused ${event.command}: ${event.reason}"
            },
        )
    }

    private fun notification(): Notification {
        val channel = NotificationChannel("car", "Car connection", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(this, channel.id)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Listening to the car")
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    private companion object {
        const val MIN_BACKOFF_SECONDS = 5L
        const val MAX_BACKOFF_SECONDS = 60L
    }
}
