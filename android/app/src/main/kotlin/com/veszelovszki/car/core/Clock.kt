package com.veszelovszki.car.core

interface Clock {
    /** Unix milliseconds, for timestamps. Can jump. */
    fun wall(): Long

    /** Milliseconds that only go forward and keep counting while the phone sleeps, for ages and intervals. */
    fun mono(): Long

    fun sleep(millis: Long)
}

object PhoneClock : Clock {
    override fun wall() = System.currentTimeMillis()
    override fun mono() = android.os.SystemClock.elapsedRealtime()
    override fun sleep(millis: Long) = Thread.sleep(millis)
}
