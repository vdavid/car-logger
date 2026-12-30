package com.veszelovszki.car.elm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LateAnswersTest {
    @Test fun `speed and rpm in one late answer go to the question that asked for both`() {
        val sorted = LateAnswers.sort(
            listOf(Question(1, "7E0", SpeedAndRpm.COMMAND)), Question(2, "7E2", "218A"), listOf("7E806410D320C143D00", "7EA06618A8063808C00"),
        )!!
        assertEquals(listOf(1L), sorted.late.map { it.question })
        assertEquals("7E803410D32" to "7E804410C143D", SpeedAndRpm.split(sorted.late.single().lines))
        assertEquals(listOf("7EA06618A8063808C00"), sorted.own)
    }

    @Test fun `only a whole answer has both`() {
        assertEquals("7E803410D00" to "7E804410C143D", SpeedAndRpm.split(listOf("7E806410C143D0D00")))
        for (bad in listOf(listOf("NO DATA"), listOf("7E803410D32"), listOf("7E806410D320C14"), listOf("7EA06410D320C143D"), listOf("7E806410D320D143D"), listOf("7E806410D320C143D", "7E803410D32"), emptyList())) {
            assertEquals("$bad", null, SpeedAndRpm.split(bad))
        }
    }

    /** `7E0 010D` gets the ID of its place, from 1 on. */
    private fun questions(vararg names: String) = names.mapIndexed { i, name -> Question(i + 1L, name.substringBefore(' '), name.substringAfter(' ')) }

    /** The last one is the one just asked. */
    private fun sort(names: List<String>, vararg lines: String) =
        questions(*names.toTypedArray()).let { LateAnswers.sort(it.dropLast(1), it.last(), lines.toList()) }

    private fun LateAnswers.credited() = late.associate { it.question to it.lines }

    @Test fun `a crowd of answers goes where each belongs`() {
        val sorted = sort(
            listOf("7E0 010D", "7E0 010C", "7E2 218A", "7E0 0106", "7E0 0107", "7E0 0105"),
            "7E803410D2A", "7E804410C1234", "7EA06618A81238123", "7E803410680", "7E803410780", "7E80341055A",
        )!!
        assertEquals(listOf("7E80341055A"), sorted.own)
        assertEquals(
            mapOf(1L to listOf("7E803410D2A"), 2L to listOf("7E804410C1234"), 3L to listOf("7EA06618A81238123"), 4L to listOf("7E803410680"), 5L to listOf("7E803410780")),
            sorted.credited(),
        )
        assertEquals(emptyList<Question>(), sorted.waiting)
    }

    @Test fun `with two questions it could belong to, an answer counts for none`() {
        // The first speed got lost, or the second one.
        val sorted = sort(listOf("7E0 010D", "7E0 010D", "7E0 010C", "7E2 218A"), "7E803410D2A", "7E804410C1234", "7EA06618A81238123")!!
        assertEquals(mapOf(3L to listOf("7E804410C1234")), sorted.credited())
        assertEquals(listOf("7EA06618A81238123"), sorted.own)
        // Both are here, so the order says which is which.
        val both = sort(listOf("7E0 010D", "7E0 010D", "7E0 010C"), "7E803410D2A", "7E803410D2B", "7E804410C1234")!!
        assertEquals(mapOf(1L to listOf("7E803410D2A"), 2L to listOf("7E803410D2B")), both.credited())
        // Between two others there's one place only.
        val between = sort(listOf("7E0 010D", "7E0 010C", "7E0 010D", "7E2 218A", "7E0 0105"), "7E804410C1234", "7E803410D2A", "7E80341055A")!!
        assertEquals(mapOf(2L to listOf("7E804410C1234"), 3L to listOf("7E803410D2A")), between.credited())
    }

    @Test fun `the same PID from another ECU, or another PID, is another answer`() {
        assertNull(sort(listOf("7E0 010D", "7E0 010C"), "7EA03410D2A", "7E804410C1234"))
        assertNull(sort(listOf("7E0 010D", "7E0 010C"), "7E803410F2A", "7E804410C1234"))
        assertNull("the order is wrong", sort(listOf("7E0 010D", "7E0 010C", "7E0 0105"), "7E804410C1234", "7E803410D2A", "7E80341055A"))
        assertNull(sort(listOf("7E0 010D", "7E0 010C"), "7E803410D2A", "7E8 41 garbled"))
        assertNull(sort(listOf("7E0 010D"), "NO DATA"))
    }

    @Test fun `without its own answer, the last question goes on waiting`() {
        val sorted = sort(listOf("7E0 010D", "7E0 010C", "7E2 218A"), "7E803410D2A", "7E804410C1234")!!
        assertEquals(listOf("NO DATA"), sorted.own)
        assertEquals(setOf(1L, 2L), sorted.credited().keys)
        assertEquals(false, sorted.hasOwn)
    }

    @Test fun `an answer that may be an earlier question's says so, and the last one goes on waiting`() {
        val sorted = sort(listOf("7E0 010D", "7E0 010C", "7E0 010D", "7E0 010D"), "7E803410D2A")!!
        assertEquals(listOf("7E803410D2A"), sorted.own)
        assertEquals(1L, sorted.maybeOf)
        assertEquals(listOf(2L, 3L, 4L), sorted.waiting.map { it.id })
        assertEquals(emptyMap<Long, List<String>>(), sorted.credited())
        // Behind another answer, only what was asked after that one's question can be meant.
        val behind = sort(listOf("7E0 010D", "7E0 010C", "7E0 010D", "7E0 010D"), "7E804410C1234", "7E803410D2A")!!
        assertEquals(3L, behind.maybeOf)
        assertEquals(listOf(4L), behind.waiting.map { it.id })
        // With nothing alike waiting, there's no doubt, and nobody waits any more.
        val sure = sort(listOf("7E0 010D", "7E0 010C"), "7E804410C1234")!!
        assertNull(sure.maybeOf)
        assertEquals(emptyList<Question>(), sure.waiting)
    }

    @Test fun `long answers count only whole`() {
        val whole = arrayOf("7EA1009619211223344", "7EA2155667700000000")
        val sorted = sort(listOf("7E2 2192", "7E0 010C"), *whole, "7E804410C1234")!!
        assertEquals(mapOf(1L to whole.toList()), sorted.credited())
        val cut = sort(listOf("7E2 2192", "7E0 010C"), "7EA1009619211223344", "7E804410C1234")!!
        assertEquals(emptyMap<Long, List<String>>(), cut.credited())
        assertEquals("cut short by the crowd", listOf("NO DATA"), sort(listOf("7E0 010C", "7E2 2192"), "7E804410C1234", "7EA1009619211223344")!!.own)
        assertNull("a rest without its beginning", sort(listOf("7E2 2192", "7E0 010C"), "7EA2155667700000000", "7E804410C1234"))
        assertNull("out of order", sort(listOf("7E2 2192", "7E0 010C"), "7EA1011619211223344", "7EA2255667788990011", "7E804410C1234"))
    }

    @Test fun `a refusal fits any request of its service, so mostly it's nobody's`() {
        val sorted = sort(listOf("7E2 2192", "7E2 2141", "7E0 010C"), "7EA037F2112", "7E804410C1234")!!
        assertEquals(emptyMap<Long, List<String>>(), sorted.credited())
        assertEquals(setOf(1L), sort(listOf("7E2 2192", "7E0 010C"), "7EA037F2112", "7E804410C1234")!!.credited().keys)
        val waits = sort(listOf("7E2 2192", "7E0 010C"), "7EA037F2178", "7EA0461920102", "7E804410C1234")!!
        assertEquals(mapOf(1L to listOf("7EA0461920102")), waits.credited())
    }

    @Test fun `behind 750, the sub-address is part of who answers`() {
        val sorted = sort(listOf("750/C3 21F0", "750/40 21F0", "7E0 010C"), "758400361F001", "7E804410C1234")!!
        assertEquals(mapOf(2L to listOf("758400361F001")), sorted.credited())
        assertNull(sort(listOf("750/C3 21F0", "7E0 010C"), "758C40361F001", "7E804410C1234"))
    }

    @Test fun `a setting gets its OK, and the answers ahead of it aren't lost`() {
        val sorted = LateAnswers.sort(questions("7E0 010D", "7E0 010C"), null, listOf("7E803410D2A", "OK"))!!
        assertEquals(listOf("OK"), sorted.own)
        assertEquals(setOf(1L), sorted.credited().keys)
        assertEquals(listOf(2L), sorted.waiting.map { it.id })
        assertNull(LateAnswers.sort(questions("7E0 010D"), null, listOf("7E803410D2A")))
    }

    @Test fun `a question to everyone may be anybody's`() {
        val sorted = sort(listOf("7DF 010D", "7E0 010D", "7E0 010C"), "7E803410D2A", "7E804410C1234")!!
        assertEquals(emptyMap<Long, List<String>>(), sorted.credited())
    }
}
