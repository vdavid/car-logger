package com.veszelovszki.car

import com.veszelovszki.car.elm.ElmEvent
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.time.Instant

/** JSONL record of everything said to and by the adapter. Keeps the last [MAX_BYTES] to twice that. */
class Journal(private val file: File) {
    @Synchronized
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
            if (file.length() > MAX_BYTES) file.renameTo(File(file.path + ".old"))
            file.appendText(line + "\n")
        } catch (e: IOException) {
            AppState.log("Couldn't write the journal: ${e.message}")
        }
    }

    /** The last [count] lines, or as many as the last few megabytes hold. */
    @Synchronized
    fun tail(count: Int): List<String> {
        if (count <= 0 || !file.exists()) return emptyList()
        return RandomAccessFile(file, "r").use { input ->
            val start = maxOf(0, input.length() - MAX_TAIL_BYTES)
            input.seek(start)
            val bytes = ByteArray((input.length() - start).toInt()).also(input::readFully)
            val lines = bytes.decodeToString().trimEnd('\n').split('\n')
            // Unless it starts at the top, the first line is cut.
            (if (start > 0) lines.drop(1) else lines).filter { it.isNotEmpty() }.takeLast(count)
        }
    }

    private companion object {
        const val MAX_TAIL_BYTES = 4L * 1024 * 1024
        const val MAX_BYTES = 50L * 1024 * 1024
    }
}
