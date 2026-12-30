package com.veszelovszki.car

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.VibrationEffect
import android.os.VibratorManager

/** Says that a step in Discovery mode is done, to someone who looks at a switch. */
class DiscoverySignal(context: Context) {
    private val vibrator = context.getSystemService(VibratorManager::class.java)?.defaultVibrator

    /** One for the life of the process: letting it go while it plays would cut the sound off. */
    private val tone by lazy {
        try {
            ToneGenerator(AudioManager.STREAM_MUSIC, ToneGenerator.MAX_VOLUME)
        } catch (_: RuntimeException) { // Android has only so many of them. The vibration is still there.
            null
        }
    }

    fun give() {
        vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 120, 80, 200), -1))
        tone?.startTone(ToneGenerator.TONE_PROP_ACK, 250)
    }
}
