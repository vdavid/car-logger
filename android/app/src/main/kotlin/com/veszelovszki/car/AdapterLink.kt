package com.veszelovszki.car

import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.companion.AssociationInfo
import android.companion.AssociationRequest
import android.companion.BluetoothDeviceFilter
import android.companion.CompanionDeviceManager
import android.companion.CompanionDeviceService
import android.companion.DevicePresenceEvent
import android.companion.ObservingDevicePresenceRequest
import android.content.Context
import android.content.IntentSender

/**
 * The adapter as Android's "companion device": one tap, once. It lets the app start its foreground service from the
 * background at any time, and keeps the process bound while the adapter is connected.
 */
@SuppressLint("MissingPermission") // Callers hold BLUETOOTH_CONNECT.
object AdapterLink {
    private var asked = false

    /** The settings name another adapter, which gets its own question. */
    fun askAgain() {
        asked = false
    }

    /** Shows the system's question if it's still unanswered, at most once per process. Returns whether it did. */
    fun askOnce(activity: Activity): Boolean {
        val manager = activity.getSystemService(CompanionDeviceManager::class.java) ?: return false
        val adapter = activity.getSystemService(BluetoothManager::class.java)?.adapter ?: return false
        val device = adapter.bondedDevices.orEmpty().firstOrNull { AdapterConnector.isAdapter(activity, it.name) } ?: return false
        // An earlier adapter may still be linked, and that doesn't count for this one.
        if (manager.myAssociations.any { it.deviceMacAddress?.toString().equals(device.address, ignoreCase = true) }) {
            observe(activity)
            return false
        }
        if (asked) return false
        asked = true

        val filter = BluetoothDeviceFilter.Builder().setAddress(device.address).build()
        val request = AssociationRequest.Builder().addDeviceFilter(filter).setSingleDevice(true).build()
        manager.associate(request, activity.mainExecutor, object : CompanionDeviceManager.Callback() {
            override fun onAssociationPending(intentSender: IntentSender) {
                try {
                    activity.startIntentSenderForResult(intentSender, 2, null, 0, 0, 0)
                } catch (e: IntentSender.SendIntentException) {
                    AppState.log("Couldn't ask to link the adapter: ${e.message}")
                }
            }

            override fun onAssociationCreated(associationInfo: AssociationInfo) {
                AppState.log("The adapter is linked, so the app can start by itself")
                observe(activity)
            }

            override fun onFailure(error: CharSequence?) = AppState.log("The adapter isn't linked: $error")
        })
        return true
    }

    private fun observe(context: Context) {
        val manager = context.getSystemService(CompanionDeviceManager::class.java)
        for (association in manager.myAssociations) {
            try {
                manager.startObservingDevicePresence(
                    ObservingDevicePresenceRequest.Builder().setAssociationId(association.id).build(),
                )
            } catch (e: RuntimeException) { // Not worth a crash: StartReceiver does the main work.
                AppState.log("Can't watch for the adapter: ${e.message}")
            }
        }
    }
}

class PresenceService : CompanionDeviceService() {
    override fun onDevicePresenceEvent(event: DevicePresenceEvent) {
        if (event.event == DevicePresenceEvent.EVENT_BT_CONNECTED && !CarService.isRunning) {
            CarService.start(this, "the adapter is present")
        }
    }
}
