package com.veszelovszki.car.core

/** How long to wait before connecting again. The longer the adapter's away, the longer. */
class RetryPace {
    private var backoffMs = FIRST_MS
    private var badSetups = 0

    fun ready() {
        backoffMs = FIRST_MS
        badSetups = 0
    }

    /** The adapter connected and then failed its setup, so it's right here. David's does that now and then. */
    fun afterBadSetup(): Long = if (++badSetups <= QUICK_TRIES) QUICK_MS else afterNoConnection()

    fun afterNoConnection(): Long = backoffMs.also { backoffMs = (it * 2).coerceAtMost(MAX_MS) }

    private companion object {
        const val QUICK_MS = 1_000L
        const val QUICK_TRIES = 4
        const val FIRST_MS = 5_000L
        const val MAX_MS = 60_000L
    }
}
