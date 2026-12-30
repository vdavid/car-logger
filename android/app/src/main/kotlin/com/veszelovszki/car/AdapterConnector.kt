package com.veszelovszki.car

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import java.io.IOException
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

/** Why there's no connection. [message] is for the log. [detail] is for David, if the phase alone doesn't say it all. */
class LinkFailure(val phase: Phase, message: String, val detail: String? = null) : IOException(message)

/** Finds the paired adapter and opens a serial (RFCOMM) socket to it. */
@SuppressLint("MissingPermission") // CarService only runs once BLUETOOTH_CONNECT is granted.
class AdapterConnector(private val context: Context) {
    @Volatile private var current: BluetoothSocket? = null

    /** Counts calls of [close], so an attempt notices one and doesn't go on with its next way to connect. */
    private val closes = AtomicInteger()

    /** Blocks until connected. Throws [LinkFailure]. */
    fun connect(): BluetoothSocket {
        val before = closes.get()
        val bluetooth = context.getSystemService(BluetoothManager::class.java)?.adapter
            ?: throw LinkFailure(Phase.BLUETOOTH_OFF, "This phone has no Bluetooth")
        if (!bluetooth.isEnabled) throw LinkFailure(Phase.BLUETOOTH_OFF, "Bluetooth is off")

        val name = Settings.adapterName(context)
        // One that's called exactly that goes first.
        val named = bluetooth.bondedDevices.orEmpty().filter { AdapterName.matches(it.name, name) }
            .sortedByDescending { AdapterName.areSame(it.name.orEmpty(), name) }
        if (named.isEmpty()) {
            throw LinkFailure(Phase.NOT_PAIRED, "\"$name\" isn't paired. Pair it in Settings > Bluetooth, PIN 1234")
        }
        val device = named.firstOrNull { it.type != BluetoothDevice.DEVICE_TYPE_LE }
            ?: throw LinkFailure(Phase.NOT_PAIRED, "\"$name\" is paired as Bluetooth LE only, and this app needs classic Bluetooth",
                "It's paired in a way the app can't use. Remove it there and pair it again.")

        val attempts = listOf<Pair<String, () -> BluetoothSocket>>(
            "secure SPP" to { device.createRfcommSocketToServiceRecord(SPP) },
            "insecure SPP" to { device.createInsecureRfcommSocketToServiceRecord(SPP) },
            "channel 1" to {
                device.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
                    .invoke(device, 1) as BluetoothSocket
            },
        )
        var failure = "no attempt made"
        for ((label, open) in attempts) {
            var socket: BluetoothSocket? = null
            try {
                socket = open()
                current = socket
                if (closes.get() != before) throw IOException("cut short")
                socket.connect()
                AppState.log("Connected over $label to ${device.name}")
                return socket
            } catch (e: Exception) { // Reflection adds its own exception types to IOException.
                failure = "$label: ${e.message ?: e.javaClass.simpleName}"
                AppState.log("Connecting over $failure")
                try { socket?.close() } catch (_: IOException) {}
                if (closes.get() != before) throw LinkFailure(Phase.CONNECTING, "Connecting was cut short")
            }
        }
        throw LinkFailure(
            Phase.CONNECTING, "Can't reach \"$name\" ($failure)",
            "The adapter didn't answer. It's probably out of range.",
        )
    }

    /** Also ends a [connect] that's under way. */
    fun close() {
        closes.incrementAndGet()
        try { current?.close() } catch (_: IOException) {}
        current = null
    }

    companion object {
        /** By the name in the settings. */
        fun isAdapter(context: Context, name: String?) = AdapterName.matches(name, Settings.adapterName(context))

        /** What the app could use as an adapter, for picking one. The names are private: only the page gets them. */
        @SuppressLint("MissingPermission") // Callers hold BLUETOOTH_CONNECT.
        fun paired(context: Context): List<String> = context.getSystemService(BluetoothManager::class.java)?.adapter?.bondedDevices.orEmpty()
            .filter { it.type != BluetoothDevice.DEVICE_TYPE_LE }.mapNotNull { it.name }.filter { AdapterName.tidy(it) == it }.distinct().sorted()

        private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}
