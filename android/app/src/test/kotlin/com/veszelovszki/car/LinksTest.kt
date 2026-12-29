package com.veszelovszki.car

import android.app.Activity
import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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

    @Test fun `nothing else does, however close`() {
        for (address in listOf("", "https://svelte.dev/?km=380123", "http://svelte.dev", "https://svelte.dev@example.com", "geo:51.5,-0.1", "tel:1", "intent://svelte.dev"))
            assertNull(address, opened(address))
    }
}
