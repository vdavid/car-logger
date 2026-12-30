package com.veszelovszki.car

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Starts the service with the app closed, after a reboot or an update, or when something else connected the adapter. The
 * usual start is [VehicleReceiver]: a classic Bluetooth adapter waits to be called, so nothing announces it.
 */
class StartReceiver : BroadcastReceiver() {
    @SuppressLint("MissingPermission") // Without BLUETOOTH_CONNECT the Bluetooth broadcast doesn't arrive.
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                UploadJob.schedule(context)
                VehicleWatch.register(context)
                CarService.start(context, "after ${intent.action?.substringAfterLast('.')}")
            }
            BluetoothDevice.ACTION_ACL_CONNECTED -> {
                val device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java) ?: return
                // The service's own attempts end up here too. Counting them would keep it trying forever.
                if (!AdapterConnector.isAdapter(context, device.name) || CarService.isRunning) return
                CarService.start(context, "the adapter connected")
            }
        }
    }
}
