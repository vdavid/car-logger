package com.veszelovszki.car

/** What the adapter calls itself in Bluetooth, as typed or picked in the settings. */
object AdapterName {
    const val DEFAULT = "VLINK"
    private const val MAX_LENGTH = 60

    /** Shorter ones are in the names of too many other things, so those have to match whole. */
    private const val MIN_PART = 3

    /** The name to keep for whatever was typed. Without a letter or digit in it, that's the usual one. */
    fun tidy(typed: String?): String {
        val name = typed.orEmpty().filterNot(Char::isISOControl).trim().take(MAX_LENGTH).trim()
        return if (key(name).isEmpty()) DEFAULT else name
    }

    /** Whether they'd find the same devices. */
    fun areSame(one: String, other: String) = key(one) == key(other)

    /** `VLINK` also finds `V-LINK` and `Android-Vlink`, and the log shows which one it is. */
    fun matches(device: String?, wanted: String): Boolean {
        val whole = key(device.orEmpty())
        val part = key(tidy(wanted))
        return whole == part || part.length >= MIN_PART && part in whole
    }

    private fun key(name: String) = name.uppercase().filter(Char::isLetterOrDigit)
}
