package com.veszelovszki.car

import android.annotation.SuppressLint
import android.content.Context
import org.json.JSONException
import org.json.JSONObject

/**
 * How far the owner is in each maintenance guide. The page decides what's in there and what it still means (`ui/src/logic/progress.ts`),
 * and this only keeps it: someone under the car shouldn't lose their place because the phone locked, or the app closed.
 */
class GuideTicks(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("guides", Context.MODE_PRIVATE)

    /** By the task's ID, ready for the page. A damaged one is left out. */
    fun json(): String {
        val all = JSONObject()
        for ((id, text) in prefs.all) (text as? String)?.let(::read)?.let { all.put(id, it) }
        return all.toString()
    }

    /** Writes at once and waits for it, so call it off the main thread. An empty [text] forgets the task's ticks. */
    @SuppressLint("ApplySharedPref")
    fun save(id: String, text: String) {
        if (id.isEmpty() || id.length > MAX_ID || text.length > MAX_TEXT) return AppState.log("Odd ticks for a guide")
        val edit = prefs.edit()
        if (text.isEmpty()) edit.remove(id) else edit.putString(id, (read(text) ?: return AppState.log("Unreadable ticks for a guide")).toString())
        if (!edit.commit()) AppState.log("Couldn't keep a guide's ticks")
    }

    private fun read(text: String): JSONObject? = try {
        JSONObject(text)
    } catch (_: JSONException) {
        null
    }

    private companion object {
        const val MAX_ID = 200

        /** The longest guide has about 40 steps, which takes 2,000. */
        const val MAX_TEXT = 20_000
    }
}
