package com.veszelovszki.car

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class GuideTicksTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private fun kept() = JSONObject(GuideTicks(app).json())

    @Test fun `ticks survive a restart, each task's by itself`() {
        assertEquals("{}", GuideTicks(app).json())
        GuideTicks(app).save("7", """{"done":["a"]}""")
        GuideTicks(app).save("ö \"b\"", """{"done":["b","c"]}""")
        GuideTicks(app).save("7", """{"done":["a","d"]}""")
        assertEquals(2, kept().length())
        assertEquals("d", kept().getJSONObject("7").getJSONArray("done").getString(1))
        GuideTicks(app).save("7", "")
        assertFalse(kept().has("7"))
        assertEquals(2, kept().getJSONObject("ö \"b\"").getJSONArray("done").length())
    }

    @Test fun `what isn't an object changes nothing, and nothing gets logged about the task`() {
        GuideTicks(app).save("private oil", """{"done":["a"]}""")
        for (odd in listOf("[]", "text", "{", "{\"a\":\"${"x".repeat(30_000)}\"}")) GuideTicks(app).save("private oil", odd)
        GuideTicks(app).save("", "{}")
        assertEquals("""{"private oil":{"done":["a"]}}""", GuideTicks(app).json())
        assertFalse(AppState.lastLines(500).any { "private oil" in it })
    }

    @Test fun `the page gets it as an object, whatever follows`() {
        GuideTicks(app).save("7", """{"a":1}); alert(1""")
        assertEquals("""{"7":{"a":1}}""", GuideTicks(app).json())
    }
}
