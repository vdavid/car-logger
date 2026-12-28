package com.veszelovszki.car

import android.annotation.SuppressLint
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Starts the service with the app closed. A classic Bluetooth adapter waits to be called, so nothing announces it. The
 * car's own hands-free does call the phone when the ignition goes on, and that's the usual sign to go looking.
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
                if (device.name == AdapterConnector.DEVICE_NAME) {
                    // The service's own attempts end up here too. Counting them would keep it trying forever.
                    if (!CarService.isRunning) CarService.start(context, "the adapter connected")
                } else if (device.bluetoothClass?.deviceClass !in neverACar) {
                    CarService.start(context, "a device connected that may be the car")
                }
            }
        }
    }

    private companion object {
        /** Everything else counts, since cars describe themselves in several ways. */
        val neverACar = setOf(
            BluetoothClass.Device.AUDIO_VIDEO_WEARABLE_HEADSET,
            BluetoothClass.Device.AUDIO_VIDEO_HEADPHONES,
            BluetoothClass.Device.AUDIO_VIDEO_LOUDSPEAKER,
            BluetoothClass.Device.AUDIO_VIDEO_PORTABLE_AUDIO,
            BluetoothClass.Device.AUDIO_VIDEO_HIFI_AUDIO,
            BluetoothClass.Device.WEARABLE_WRIST_WATCH,
            BluetoothClass.Device.COMPUTER_LAPTOP,
            BluetoothClass.Device.COMPUTER_DESKTOP,
            BluetoothClass.Device.PHONE_SMART,
        )
    }
}
