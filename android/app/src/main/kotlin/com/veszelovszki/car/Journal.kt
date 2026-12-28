package com.veszelovszki.car

import com.veszelovszki.car.core.JsonLog
import com.veszelovszki.car.elm.ElmEvent
import java.io.File
import java.io.IOException
import java.time.Instant

/** JSONL record of everything said to and by the adapter. */
class Journal(file: File) {
    private val lines = JsonLog(file, MAX_BYTES)

    fun append(event: ElmEvent) {
        val ts = Instant.now().toString()
        val line = when (event) {
            is ElmEvent.Request -> Json.obj("ts" to ts, "type" to "request", "command" to event.command)
            is ElmEvent.Response -> Json.obj(
                "ts" to ts, "type" to "response", "command" to event.reply.command,
                "lines" to event.reply.lines, "timedOut" to event.reply.timedOut, "ms" to event.reply.millis,
            )
            is ElmEvent.Refused -> Json.obj(
                "ts" to ts, "type" to "refused", "command" to event.command, "reason" to event.reason,
            )
        }
        try {
            lines.append(listOf(line))
        } catch (e: IOException) {
            AppState.log("Couldn't write the journal: ${e.message}")
        }
    }

    fun tail(count: Int): List<String> = lines.tail(count)

    private companion object {
        const val MAX_BYTES = 50L * 1024 * 1024
    }
}
