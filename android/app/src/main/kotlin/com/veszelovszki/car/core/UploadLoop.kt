package com.veszelovszki.car.core

import java.io.Closeable
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Uploads on its own thread, so polling never waits: every two minutes while something is pending, less often after
 * failures, and at once on [now]. Second sends alone never start one, since they can ride along with the next upload.
 */
class UploadLoop(private val store: Store, private val uploader: Uploader) : Closeable {
    private val wake = Semaphore(0)
    @Volatile private var closed = false

    private val worker = thread(name = "upload", isDaemon = true) {
        var failures = 0
        while (!closed) {
            if (uploader.sendAll()) failures = 0 else failures++
            do {
                val wait = (EVERY_SECONDS shl failures.coerceAtMost(4)).coerceAtMost(MAX_SECONDS)
                val asked = wake.tryAcquire(wait, TimeUnit.SECONDS)
                if (asked) failures = 0
            } while (!closed && !asked && store.pending == 0L)
        }
    }

    /** A network appeared, or a connection to the car did. */
    fun now() {
        if (wake.availablePermits() == 0) wake.release()
    }

    override fun close() {
        closed = true
        now()
    }

    private companion object {
        const val EVERY_SECONDS = 120L
        const val MAX_SECONDS = 900L
    }
}
