package com.veszelovszki.car.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FaultCodesTest {
    private val engine = FaultCodes.requests[0]
    private val hybrid = FaultCodes.requests[1]
    private fun data(hex: String) = Answer.Data(hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray())
    private fun round(vararg answers: Answer, codes: FaultCodes = FaultCodes()) =
        FaultCodes.requests.zip(answers).map { (request, answer) -> codes.heard(request, answer) }
    private val none = data("00")
    private val refused = Answer.Refused(0x11)

    @Test fun `decodes all four letters`() {
        assertEquals(listOf("P0A80", "P3190", "C1241", "B2799", "U0100"), FaultCodes.decode(data("050A80319052 41A799C100".replace(" ", "")).bytes))
        assertEquals(emptyList<String>(), FaultCodes.decode(none.bytes))
        assertEquals("padding", listOf("P0420"), FaultCodes.decode(data("0104200000").bytes))
        assertNull("cut short", FaultCodes.decode(data("020420").bytes))
        assertNull("more than it says", FaultCodes.decode(data("000420").bytes))
    }

    @Test fun `says nothing before all four were asked, then none only on the ECUs' own word`() {
        assertEquals(listOf(null, null, null, ""), round(none, none, none, none))
        assertEquals("pending codes may be unknown to an ECU", "", round(none, none, refused, refused).last())
        assertNull(round(none, refused, none, none).last())
        assertNull(round(none, Answer.Silence, none, none).last())
        assertNull(round(none, none, none, Answer.Silence).last())
        assertNull(round(none, none, none, Answer.Refused(0x21)).last())
        assertNull(round(none, none, none, data("02")).last())
    }

    @Test fun `a code shows whoever else is silent, once, and doesn't go away by silence`() {
        val codes = FaultCodes()
        assertEquals("P0A80", round(Answer.Silence, data("010A80"), Answer.Silence, data("010A80"), codes = codes).last())
        assertEquals("P0A80", codes.heard(hybrid, Answer.Silence))
        assertEquals("P0420,P0A80", codes.heard(engine, data("010420")))
        for ((request, answer) in FaultCodes.requests.zip(List(4) { none })) codes.heard(request, answer)
        assertEquals("", codes.heard(engine, none))
    }

    @Test fun `codes that the car isn't sure about are known apart`() {
        val codes = FaultCodes()
        assertNull(codes.pendingText)
        round(data("010A80"), none, data("010420"), refused, codes = codes)
        assertEquals("P0420", codes.pendingText)
        assertEquals("", FaultCodes().also { round(data("010A80"), none, none, none, codes = it) }.pendingText)
        assertNull("nobody can say", FaultCodes().also { round(none, none, refused, refused, codes = it) }.pendingText)
        assertNull(FaultCodes().also { round(none, none, none, Answer.Silence, codes = it) }.pendingText)
    }
}
