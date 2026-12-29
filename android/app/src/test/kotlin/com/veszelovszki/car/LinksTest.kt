package com.veszelovszki.car

import android.app.Activity
import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class LinksTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).get()

    private fun opened(address: String): Intent? {
        Links.open(activity, address)
        return shadowOf(activity).nextStartedActivity
    }

    @Test fun `an address on the list opens in the browser`() {
        for (address in listOf("https://svelte.dev", Links.MAP_CREDIT)) {
            val intent = opened(address)!!
            assertEquals(Intent.ACTION_VIEW, intent.action)
            assertEquals(address, intent.dataString)
        }
    }

    @Test fun `a link in the owner's own notes opens, and only the whole of it`() {
        val notes = listOf("Watch [this](https://example.com/watch?v=a_b), or https://example.org/manual_(2).\nAnd <https://example.net/x>, **https://example.net/bold**")
        for (address in listOf("https://example.com/watch?v=a_b", "https://example.org/manual_(2)", "https://example.net/x", "https://example.net/bold"))
            assertTrue(address, Links.isAllowed(address, notes))
        for (address in listOf("https://example.com", "https://example.com/watch?v=a", "https://example.com/watch?v=a_b&km=380123", "http://example.com/watch?v=a_b", "https://example.org/other", "https://", ""))
            assertFalse(address, Links.isAllowed(address, notes))
        assertFalse(Links.isAllowed("https://example.com/watch?v=a_b", emptyList()))
    }

    @Test fun `some links in notes don't open`() {
        for (address in listOf("http://example.com/", "https://known.example@example.com/", "javascript:alert(1)", "intent://example.com#Intent;end", "file:///x", "https:example.com"))
            assertFalse(address, Links.isAllowed(address, listOf("[a]($address)", address)))
    }

    @Test fun `nothing else does, however close`() {
        for (address in listOf("", "https://svelte.dev/?km=380123", "http://svelte.dev", "https://svelte.dev@example.com", "geo:51.5,-0.1", "tel:1", "intent://svelte.dev"))
            assertNull(address, opened(address))
    }
}
