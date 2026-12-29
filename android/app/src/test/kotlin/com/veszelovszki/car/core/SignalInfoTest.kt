package com.veszelovszki.car.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SignalInfoTest {
    private val info = JSONObject(SignalInfo.json(realCatalog))

    @Test fun `every signal of the catalog is in it, with a name and a group`() {
        val keys = realCatalog.requests.flatMap { it.signals }.map { it.key }
        assertEquals(keys.toSet() + Broadcasts.signals.values.flatten().map { it.key } + "fault_codes", info.keys().asSequence().toSet())
        for (key in keys) {
            val about = info.getJSONObject(key)
            assertTrue(key, about.getString("name").isNotBlank() && about.getString("request").isNotBlank())
            assertFalse("$key has no group", about.getString("group") == "Other")
        }
    }

    @Test fun `it says how a signal is asked for`() {
        val coolant = info.getJSONObject("coolant_c")
        assertEquals("""{"name":"Coolant temperature","unit":"°C","group":"Engine","request":"7E0 0105"}""", coolant.toString())
        assertEquals("7E0 03, 7E2 03, 7E0 07, 7E2 07", info.getJSONObject("fault_codes").getString("request"))
        val tires = info.getJSONObject("tire_pressures_raw")
        assertEquals("Tires", tires.getString("group"))
        assertEquals("750/2A 2130", tires.getString("request"))
        assertTrue(tires.getBoolean("raw"))
        assertFalse("no unit at all, rather than an empty one", info.getJSONObject("mil").has("unit"))
    }

    @Test fun `the group follows the ECU, except where the answer is about something else`() {
        fun group(header: String, command: String, subAddress: String? = null) = SignalInfo.group(Ask.Query(header, command, subAddress))
        assertEquals("Hybrid system", group("7E2", "2161"))
        assertEquals("Battery", group("7E2", "2192"))
        assertEquals("Climate", group("7E2", "0146"))
        assertEquals("Body and lights", group("750", "2113", "40"))
        assertEquals("Body and lights", SignalInfo.group(Ask.Listen("620")))
        assertEquals("Other", group("7D2", "2101"))
    }
}
