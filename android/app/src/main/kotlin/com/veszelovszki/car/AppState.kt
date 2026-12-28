package com.veszelovszki.car

import com.veszelovszki.car.elm.ElmSession
import java.time.LocalTime
import java.time.temporal.ChronoUnit

/** What the service is up to, readable from the activity and the debug server. */
object AppState {
    private const val MAX_LOG_LINES = 500
    private val lines = ArrayDeque<String>()

    @Volatile var status = "Not started"
        private set
    @Volatile var adapter: String? = null
    @Volatile var session: ElmSession? = null

    fun setStatus(text: String) {
        if (text == status) return
        status = text
        log(text)
    }

    @Synchronized
    fun log(line: String) {
        if (lines.size == MAX_LOG_LINES) lines.removeFirst()
        lines.addLast("${LocalTime.now().truncatedTo(ChronoUnit.MILLIS)} $line")
    }

    @Synchronized
    fun lastLines(count: Int): List<String> = lines.takeLast(count)
}
