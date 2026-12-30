package com.veszelovszki.car.elm

/** One hex request that went out. [to] is the header, with its sub-address if there is one, or null if nobody knows. */
data class Question(val id: Long, val to: String?, val command: String)

/** An answer that came in the reply to a later question. [question] is the [Question.id] it belongs to, for sure. */
class LateAnswer(val question: Long, val lines: List<String>)

/**
 * David's adapter keeps answers to itself now and then, says `NO DATA`, and prints them all in one later reply: the oldest first, the one
 * that was asked for last. Each names its ECU and what it answers, so it can go where it belongs.
 *
 * The rule: an answer counts only when there's a single question it can belong to, given that the order is kept. Some questions may have
 * stayed without one. If anything in the reply fits nowhere, the whole reply counts for nothing.
 */
internal class LateAnswers private constructor(
    /** What belongs to the last question, or `NO DATA`. */
    val own: List<String>,
    val hasOwn: Boolean,
    /** An earlier question that [own] could be the answer to just as well: the oldest one that's still waiting. */
    val maybeOf: Long?,
    val late: List<LateAnswer>,
    /** Those that may still get an answer. */
    val waiting: List<Question>,
) {
    private class Message(val lines: List<String>, val isWhole: Boolean)

    companion object {
        private val NOTHING = listOf("NO DATA")
        private val FRAME = Regex("7[0-9A-F]{2}([0-9A-F]{2}){1,8}")

        /** [asked] is null for a setting, whose `OK` comes last. Returns null if the reply has no frame in it, or one that fits nowhere. */
        fun sort(waiting: List<Question>, asked: Question?, lines: List<String>): LateAnswers? {
            val frames = if (asked == null) lines.dropLast(1).also { if (lines.lastOrNull() != "OK") return null } else lines
            if (frames.isEmpty() || !frames.all(FRAME::matches)) return null
            val messages = messages(waiting + listOfNotNull(asked), frames) ?: return null
            if (messages.isEmpty()) return null

            val hasOwn = asked != null && fits(asked, messages.last())
            val older = if (hasOwn) messages.dropLast(1) else messages
            val firsts = earliest(waiting, older) ?: return null
            // The same from the end: where both agree, there's no other way.
            val lasts = earliest(waiting.asReversed(), older.asReversed())!!.asReversed().map { waiting.lastIndex - it }
            val late = older.indices.filter { firsts[it] == lasts[it] && older[it].isWhole }.map { LateAnswer(waiting[firsts[it]].id, older[it].lines) }
            val own = when {
                asked == null -> listOf("OK")
                // Cut short by the crowd, which says nothing about the ECU.
                !hasOwn || older.isNotEmpty() && !messages.last().isWhole -> NOTHING
                else -> messages.last().lines
            }
            val left = waiting.drop((firsts.lastOrNull() ?: -1) + 1)
            if (!hasOwn) return LateAnswers(own, hasOwn = false, maybeOf = null, late, left)
            // Answers keep their order, so after a sure one, nobody before it waits any more. After an unsure one, the last question still does.
            val twin = left.indexOfFirst { fits(it, messages.last()) }
            val still = if (twin < 0) emptyList() else left.drop(twin + 1) + asked!!
            return LateAnswers(own, hasOwn = true, left.getOrNull(twin)?.id, late, still)
        }

        /** The first question in line for each message, without changing the order. Null if there's none for one of them. */
        private fun earliest(waiting: List<Question>, messages: List<Message>): List<Int>? {
            var next = 0
            return messages.map { message ->
                while (next < waiting.size && !fits(waiting[next], message)) next++
                if (next == waiting.size) return null
                next++
            }
        }

        private fun fits(question: Question, message: Message) = starts(question).matches(message.lines.first())

        /** A whole message or the first frame of one, with the echo of the request or a refusal. */
        private fun starts(question: Question): Regex {
            val service = question.command.take(2)
            val echo = if (question.command == SpeedAndRpm.COMMAND) SpeedAndRpm.ECHO else "%02X".format(service.toInt(16) + 0x40) + question.command.drop(2)
            return Regex("${prefix(question)}(0[1-7]|1[0-9A-F]{3})($echo|7F$service).*")
        }

        /** What every frame of the answer starts with. Nobody knows who answers a question to everyone. */
        private fun prefix(question: Question): String {
            val to = question.to
            return if (to == null || to == EVERYONE) "7[0-9A-F]{2}" else "%03X".format(to.take(3).toInt(16) + 8) + to.drop(4)
        }

        /** Puts the frames of long answers together. Null if one continues nothing. */
        private fun messages(questions: List<Question>, frames: List<String>): List<Message>? {
            val messages = mutableListOf<Message>()
            var i = 0
            while (i < frames.size) {
                val first = frames[i++]
                val question = questions.find { starts(it).matches(first) } ?: return null
                val start = Regex(prefix(question)).matchAt(first, 0)!!.value.length
                val body = first.drop(start)
                // "Wait for it": the answer comes in a frame of its own.
                if (Regex("037F..78.*").matches(body)) continue
                if (body[0] == '0') {
                    messages += Message(listOf(first), isWhole = body.length >= 2 + 2 * body[1].digitToInt(16))
                    continue
                }
                val lines = mutableListOf(first)
                var missing = body.substring(1, 4).toInt(16) - (body.length - 4) / 2
                while (missing > 0 && i < frames.size && frames[i].startsWith(first.take(start) + "2%X".format(lines.size % 16))) {
                    missing -= (frames[i].length - start - 2) / 2
                    lines += frames[i++]
                }
                messages += Message(lines, isWhole = missing <= 0)
            }
            return messages
        }

        /** Every ECU listens to it. */
        const val EVERYONE = "7DF"
    }
}
