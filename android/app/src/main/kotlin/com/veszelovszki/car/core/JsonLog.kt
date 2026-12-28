package com.veszelovszki.car.core

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

/** Lines in a file. Keeps the last [maxBytes] to twice that, the older half in `.old`. */
class JsonLog(private val file: File, private val maxBytes: Long) {
    private val old = File(file.path + ".old")

    @Synchronized
    @Throws(IOException::class)
    fun append(lines: List<String>) {
        if (lines.isEmpty()) return
        if (file.length() > maxBytes) file.renameTo(old)
        file.appendText(lines.joinToString("") { it + "\n" })
    }

    /** The last [count] lines, or as many as the last few megabytes hold. */
    @Synchronized
    fun tail(count: Int): List<String> {
        val recent = tail(file, count)
        return if (recent.size < count) tail(old, count - recent.size) + recent else recent
    }

    /** Everything there is, oldest first. */
    @Synchronized
    fun forEach(action: (String) -> Unit) {
        for (part in listOf(old, file)) if (part.exists()) part.forEachLine(action = action)
    }

    private fun tail(file: File, count: Int): List<String> {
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
    }
}
