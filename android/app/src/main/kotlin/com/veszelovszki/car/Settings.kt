package com.veszelovszki.car

import android.content.Context

/** What the settings screen has. Kept on the phone. */
object Settings {
    @Volatile var keepScreenOn = true
        private set

    /** Whether the app may listen for the door and gear signals. */
    @Volatile var learnDoors = true
        private set

    /** Whether overdue maintenance may put a dot on the app's icon. */
    @Volatile var iconDot = true
        private set

    /** What the adapter calls itself. Also right when nobody called [load] yet. */
    fun adapterName(context: Context) = AdapterName.tidy(prefs(context).getString("adapterName", null))

    /** For the page. */
    @Volatile var adapterName = AdapterName.DEFAULT
        private set

    /** Also right when nobody called [load] yet, like after a reboot. */
    fun isIconDotOn(context: Context) = prefs(context).getBoolean("iconDot", true)

    fun load(context: Context) {
        keepScreenOn = prefs(context).getBoolean("keepScreenOn", true)
        learnDoors = prefs(context).getBoolean("learnDoors", true)
        iconDot = isIconDotOn(context)
        adapterName = adapterName(context)
    }

    /** Takes anything. Returns whether that's another adapter now. */
    fun saveAdapterName(context: Context, typed: String): Boolean {
        val before = adapterName(context)
        val name = AdapterName.tidy(typed)
        prefs(context).edit().putString("adapterName", name).apply()
        load(context)
        AppState.touch()
        return !AdapterName.areSame(before, name)
    }

    /** [name] comes from the page. */
    fun save(context: Context, name: String, on: Boolean) {
        if (name !in setOf("keepScreenOn", "learnDoors", "iconDot")) return AppState.log("No setting called $name")
        prefs(context).edit().putBoolean(name, on).apply()
        load(context)
        // Switching it on is a wish to try again, whatever went wrong before.
        if (name == "learnDoors" && on) AppState.capture?.startOver()
        AppState.touch()
    }

    private fun prefs(context: Context) = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
}
