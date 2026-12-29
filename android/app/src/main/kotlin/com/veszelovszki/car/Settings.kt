package com.veszelovszki.car

import android.content.Context

/** The switches on the settings screen. Kept on the phone. */
object Settings {
    @Volatile var keepScreenOn = true
        private set

    /** Whether the app may listen for the door and gear signals. */
    @Volatile var learnDoors = true
        private set

    /** Whether overdue maintenance may put a dot on the app's icon. */
    @Volatile var iconDot = true
        private set

    /** Also right when nobody called [load] yet, like after a reboot. */
    fun isIconDotOn(context: Context) = prefs(context).getBoolean("iconDot", true)

    fun load(context: Context) {
        keepScreenOn = prefs(context).getBoolean("keepScreenOn", true)
        learnDoors = prefs(context).getBoolean("learnDoors", true)
        iconDot = isIconDotOn(context)
    }

    /** [name] comes from the page. */
    fun save(context: Context, name: String, on: Boolean) {
        if (name !in setOf("keepScreenOn", "learnDoors", "iconDot")) return AppState.log("No setting called $name")
        prefs(context).edit().putBoolean(name, on).apply()
        load(context)
    }

    private fun prefs(context: Context) = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
}
