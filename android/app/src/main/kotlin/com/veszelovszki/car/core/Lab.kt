package com.veszelovszki.car.core

import com.veszelovszki.car.elm.Cure
import com.veszelovszki.car.elm.ElmReply
import com.veszelovszki.car.elm.ElmSession
import com.veszelovszki.car.elm.Talk
import java.io.IOException
import java.util.Locale

/**
 * Tries every way to talk to the adapter within two minutes, and everything that may help when it's deaf. Only with a standing car, and only with
 * harmless questions that this car is known to answer. Nobody else gets to the adapter meanwhile, so the screens stand still too.
 */
class Lab(private val session: ElmSession, private val tuner: Tuner, private val clock: Clock, private val print: (String) -> Unit) {
    private class Moving : Exception()

    private class Run(val score: Score, val longestDeaf: Int, val misses: Map<String, Int>)

    private val deadline = clock.mono() + MAX_MS

    /** Returns what went wrong, or null. Every way to talk starts from a reset, and that of version 0.2 goes first, before anything can spoil it. */
    fun run(): String? = session.exclusively {
        try {
            val talks = LinkedHashMap<Talk, Run>()
            for (talk in Tuner.TALKS.sortedBy { !it.isBare }) {
                if (clock.mono() >= deadline) break
                talks[talk] = start(talk)?.let { ask(null) } ?: continue
                print(row(talk.name, talks.getValue(talk)))
            }
            fun best(among: Map<Talk, Run>) = among.maxByOrNull { (talk, run) -> tuner.worth(talk, run.score) }?.key
            val cures = LinkedHashMap<Cure, Score>()
            val best = best(talks.filterKeys { !it.isBare })
            if (best != null) {
                print("When it's deaf, with ${best.name}:")
                for (cure in Cure.entries) {
                    if (clock.mono() >= deadline || start(best) == null) break
                    val worked = Score()
                    val run = ask { deaf ->
                        // Two in a row are no coincidence.
                        if (deaf % 2 != 0) null else cure.also(session::cure) to worked
                    }
                    print(row(cure.name.lowercase(), run) + ", helped ${worked.inTime} of ${worked.asked} times")
                    cures[cure] = worked
                }
            }
            if (talks.values.none { it.score.inTime > 0 }) return@exclusively "the car answered nothing in time, so nothing is decided"
            tuner.learned(talks.mapValues { it.value.score }, cures)
            print("Chosen: ${tuner.talk.name}. ${tuner.cures()}")
            if (clock.mono() >= deadline) "it took too long, so some got fewer questions" else null
        } catch (_: Moving) {
            "the car moves, so that's it for now"
        } finally {
            if (!session.isClosed) session.use(tuner.talk, isFresh = true)
        }
    }

    /** Null if the adapter didn't even take the setup. */
    private fun start(talk: Talk): Unit? = try {
        session.use(talk, isFresh = true)
        session.takeLate()
        Unit
    } catch (e: IOException) {
        if (session.isClosed) throw e
        print("${talk.name}: it didn't start, ${e.message}")
        null
    }

    private fun row(name: String, run: Run) = "%-66s %s, up to %d missed in a row%s".format(
        Locale.ROOT, name, run.score, run.longestDeaf, run.misses.entries.joinToString("") { (what, times) -> ", $times x $what" },
    )

    /** [help] gets the number of misses in a row, and may do something about it. The next answer says whether that worked. */
    private fun ask(help: ((Int) -> Pair<Cure, Score>?)?): Run {
        val score = Score()
        val mine = HashSet<Long>()
        var deaf = 0
        var longest = 0
        var helped: Score? = null
        val misses = LinkedHashMap<String, Int>()
        val end = minOf(deadline, clock.mono() + MAX_RUN_MS)
        val questions = QUESTIONS.filter { (_, command) -> session.mayAsk(command) }
        repeat(ROUNDS) { round ->
            if (clock.mono() >= end) return@repeat
            val (header, command) = questions[round % questions.size]
            val start = clock.mono()
            val reply = session.request(header, command)
            val isInTime = Decoder.answer(Ask.Query(header, command), reply.lines) is Answer.Data
            if (command == "010D") checkSpeed(reply)
            mine += reply.question
            for (answer in session.takeLate()) if (answer.question in mine) score.late()
            helped?.asked(0, isInTime)
            helped = null
            deaf = if (isInTime) 0 else deaf + 1
            // The words are the adapter's. Anything else is an answer to something else.
            if (!isInTime) misses.merge(reply.lines.singleOrNull()?.takeIf { " " in it } ?: "something odd", 1, Int::plus)
            longest = maxOf(longest, deaf)
            if (deaf > 0) helped = help?.invoke(deaf)?.second
            score.asked(clock.mono() - start, isInTime)
        }
        return Run(score, longest, misses)
    }

    private fun checkSpeed(reply: ElmReply) {
        val data = Decoder.answer(Request.SPEED, reply.lines) as? Answer.Data ?: return
        if (data.bytes.any { it.toInt() != 0 }) throw Moving()
    }

    private companion object {
        const val ROUNDS = 32
        const val MAX_MS = 105_000L

        /** A search for the protocol that fails takes six seconds. */
        const val MAX_RUN_MS = 13_000L
        val QUESTIONS = listOf("7E0" to "010D", "7E0" to "010C", "7E2" to "218A", "7E0" to "0104")
    }
}
