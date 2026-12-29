package com.veszelovszki.car

import android.Manifest
import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.PhoneClock
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.io.File

@RunWith(RobolectricTestRunner::class)
class MaintenanceWatchTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val notifications = app.getSystemService(NotificationManager::class.java)
    private val alarms = app.getSystemService(AlarmManager::class.java)
    private val file = File.createTempFile("crm", ".json").also { it.deleteOnExit() }
    private val day = 24 * 3_600_000L

    private fun watch(vararg bad: String): MaintenanceWatch {
        val items = bad.joinToString { """{"id":"$it","name":"$it","state":"overdue","tone":"bad"}""" }
        file.writeText("1000\n{\"generated_at\":\"x\",\"maintenance\":[$items],\"service\":[],\"fuelings\":[],\"summary\":{\"per_km\":[],\"categories\":[],\"years\":[]}}")
        return MaintenanceWatch(app, CrmCopy(file, "https://crm.example.com", "token", PhoneClock, AppState::log))
    }
    private fun shown(): Notification? = shadowOf(notifications).getNotification(MaintenanceWatch.NOTIFICATION)
    private fun title() = shown()?.extras?.getString(Notification.EXTRA_TITLE)

    @Before fun allow() = shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    @After fun reset() = Settings.save(app, "iconDot", true)

    @Test fun `a notification while something is overdue, from an old copy too`() {
        val watch = watch("private oil", "belt")
        watch.update()
        assertEquals("2 maintenance tasks are due", title())
        assertTrue("quiet, and with a dot", notifications.getNotificationChannel(MaintenanceWatch.CHANNEL).let { it.canShowBadge() && it.importance == NotificationManager.IMPORTANCE_LOW })
        watch.snooze("belt")
        assertEquals("Private oil is due", title())
        watch.snooze("private oil")
        assertNull(shown())
        watch.unsnooze("belt")
        assertEquals("Belt is due", title())
        assertFalse(AppState.lastLines(500).any { "oil" in it })
        watch().update()
        assertNull("the CRM says it's all done", shown())
    }

    @Test fun `a swipe snoozes all of them, and an alarm brings them back`() {
        val now = System.currentTimeMillis()
        val watch = watch("oil", "belt")
        watch.update(now)
        assertEquals(MaintenanceWatch.SWIPED, shadowOf(shown()!!.deleteIntent).savedIntent.action)
        watch.snoozeAll(now)
        assertNull(shown())
        val alarm = shadowOf(alarms).scheduledAlarms.single()
        assertEquals(watch.attention(now)!!.nextChange, alarm.triggerAtMs)
        assertEquals("kept over a restart", 2, watch("oil", "belt").attention(now)!!.snoozed.size)
        watch.update(now + day + 3_600_000)
        assertEquals("2 maintenance tasks are due", title())
        assertTrue(shadowOf(alarms).scheduledAlarms.isEmpty())
    }

    @Test fun `the switch takes the notification away, and leaves the dots inside the app`() {
        val watch = watch("oil")
        watch.update()
        Settings.save(app, "iconDot", false)
        watch.update()
        assertNull(shown())
        assertEquals(1, watch.attention(System.currentTimeMillis())!!.dots.size)
    }

    @Test fun `the page can't snooze what isn't due`() {
        val watch = watch("oil")
        watch.snooze("something else")
        assertEquals(emptyMap<String, Long>(), watch.attention(System.currentTimeMillis())!!.snoozed)
    }

    @Test fun `without a CRM there's nothing`() {
        val watch = MaintenanceWatch(app, CrmCopy(file, "", "", PhoneClock, AppState::log))
        watch.update()
        assertNull(watch.attention(0))
        assertNull(shown())
    }

    @Test fun `Android may forbid the dot`() {
        assertTrue(MaintenanceWatch.canShowDot(app))
        shadowOf(notifications).setNotificationsEnabled(false)
        assertFalse(MaintenanceWatch.canShowDot(app))
        shadowOf(notifications).setNotificationsEnabled(true)
    }

    @Test fun `listening to the car puts no dot on the icon`() {
        notifications.createNotificationChannel(NotificationChannel("car", "Car connection", NotificationManager.IMPORTANCE_LOW))
        shadowOf(app).grantPermissions(Manifest.permission.BLUETOOTH_CONNECT)
        val service = Robolectric.buildService(CarService::class.java, Intent()).create().startCommand(0, 1)
        assertNull(notifications.getNotificationChannel("car"))
        assertFalse(notifications.getNotificationChannel("listening").canShowBadge())
        service.destroy()
    }
}
