package com.veszelovszki.car.elm

/**
 * Both values in one question, since service 01 takes several. The answer fits in one frame: `7E8 06 41 0D 32 0C 14 3D`. The car may put them in any order.
 *
 * [CommandGate] allows it as it is: three bytes, only reading. This is the only pair the app asks. Whatever is left of it when a run of characters gets
 * lost from its beginning is no service that does anything, apart from `10D0C`, which is why [ElmSession.mayAsk] wants spaces ahead of it.
 */
object SpeedAndRpm {
    const val HEADER = "7E0"
    const val COMMAND = "010D0C"

    /** What the answer has after its length, in place of an echo. The values stand in between. */
    internal const val ECHO = "41(?:0D[0-9A-F]{2}0C|0C[0-9A-F]{4}0D)"
    private val answer = Regex("7E80641(?:0D([0-9A-F]{2})0C([0-9A-F]{4})|0C([0-9A-F]{4})0D([0-9A-F]{2}))(?:[0-9A-F]{2})?")

    /** The same as the car would have answered to one question each, speed first. Null for anything but a whole answer. */
    fun split(lines: List<String>): Pair<String, String>? {
        val groups = answer.matchEntire(lines.singleOrNull() ?: return null)?.groupValues ?: return null
        return "7E803410D${groups[1] + groups[4]}" to "7E804410C${groups[2] + groups[3]}"
    }
}
