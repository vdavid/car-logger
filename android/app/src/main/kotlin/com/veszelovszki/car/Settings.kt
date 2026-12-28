package com.veszelovszki.car

import android.content.Context

/** The two switches on the settings screen. Kept on the phone. */
object Settings {
    @Volatile var keepScreenOn = true
        private set

    /** Whether the app may listen for the door and gear signals while parked. */
    @Volatile var learnDoors = true
        private set

    fun load(context: Context) {
        keepScreenOn = prefs(context).getBoolean("keepScreenOn", true)
        learnDoors = prefs(context).getBoolean("learnDoors", true)
    }

    /** [name] comes from the page. */
    fun save(context: Context, name: String, on: Boolean) {
        if (name != "keepScreenOn" && name != "learnDoors") return AppState.log("No setting called $name")
        prefs(context).edit().putBoolean(name, on).apply()
        load(context)
    }

    private fun prefs(context: Context) = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
}
