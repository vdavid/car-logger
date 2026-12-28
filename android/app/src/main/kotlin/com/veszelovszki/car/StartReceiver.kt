package com.veszelovszki.car

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Starts the service with the app closed. A classic Bluetooth adapter waits to be called, so nothing announces it. The
 * audio receiver in the car does connect to the phone, and that's the usual sign to go looking.
 */
class StartReceiver : BroadcastReceiver() {
    @SuppressLint("MissingPermission") // Without BLUETOOTH_CONNECT the Bluetooth broadcast doesn't arrive.
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                UploadJob.schedule(context)
                CarService.start(context, "after ${intent.action?.substringAfterLast('.')}")
            }
            BluetoothDevice.ACTION_ACL_CONNECTED -> {
                val device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java) ?: return
                if (device.name !in carNames) return
                // The service's own attempts end up here too. Counting them would keep it trying forever.
                if (device.name == AdapterConnector.DEVICE_NAME && CarService.isRunning) return
                CarService.start(context, "${device.name} connected")
            }
        }
    }

    private companion object {
        /** The adapter, and the audio receiver in the car. The Prius's own hands-free isn't paired with the phone. */
        val carNames = setOf(AdapterConnector.DEVICE_NAME, "Ugreen-70601")
    }
}
