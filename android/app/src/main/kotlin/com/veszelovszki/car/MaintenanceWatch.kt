package com.veszelovszki.car

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.veszelovszki.car.core.Attention
import com.veszelovszki.car.core.CrmCopy
import com.veszelovszki.car.core.Maintenance
import com.veszelovszki.car.core.Snooze
import java.time.ZoneId
import kotlin.concurrent.thread

/**
 * Keeps the snoozes, and one quiet notification while something is overdue: that's what puts the dot on the app's icon, since
 * Android has no dot without a notification. What a task is called goes there and to the page, and into no log.
 */
class MaintenanceWatch(context: Context, private val crm: CrmCopy) {
    /** It lives as long as the process, so it must never hold an activity. */
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences("maintenance", Context.MODE_PRIVATE)
    private var snoozes: Map<String, Snooze> = Maintenance.read(prefs.getString(SNOOZES, "{}")!!)

    /** Null without a CRM. */
    @Synchronized
    fun attention(now: Long): Attention? = if (crm.isOn) Maintenance.attention(crm.tasks.orEmpty(), snoozes, now) else null

    /** A day of silence. The page can only snooze what's due. */
    @Synchronized
    fun snooze(id: String, now: Long = System.currentTimeMillis()) = snooze(now) { it == id }

    /** The notification was swiped away. */
    @Synchronized
    fun snoozeAll(now: Long = System.currentTimeMillis()) {
        val dots = attention(now)?.dots.orEmpty().map { it.id }
        snooze(now) { it in dots }
    }

    @Synchronized
    fun unsnooze(id: String) {
        snoozes = snoozes - id
        update()
    }

    private fun snooze(now: Long, isMeant: (String) -> Boolean) {
        val chosen = crm.tasks.orEmpty().filter { it.isDue && isMeant(it.id) }
        snoozes = snoozes + chosen.associate { it.id to Maintenance.snooze(it, now, ZoneId.systemDefault()) }
        update(now)
    }

    /** Call it whenever something may have changed. The alarm is inexact, and doesn't wake the phone. */
    @Synchronized
    fun update(now: Long = System.currentTimeMillis()) {
        crm.tasks?.let { snoozes = Maintenance.active(it, snoozes, now) }
        prefs.edit().putString(SNOOZES, Maintenance.write(snoozes)).apply()
        val attention = attention(now)
        val title = attention?.title?.takeIf { Settings.isIconDotOn(appContext) }
        val notifications = appContext.getSystemService(NotificationManager::class.java)
        if (title == null) notifications.cancel(NOTIFICATION) else notifications.notify(NOTIFICATION, notification(title))

        val alarms = appContext.getSystemService(AlarmManager::class.java)
        val runsOut = broadcast(RUNS_OUT)
        val next = attention?.nextChange
        if (next == null) alarms.cancel(runsOut) else alarms.set(AlarmManager.RTC, next, runsOut)
    }

    private fun notification(title: String): Notification {
        createChannel(appContext)
        val open = PendingIntent.getActivity(
            appContext, 0, Intent(appContext, MainActivity::class.java).setAction(MainActivity.OPEN_SERVICE), PendingIntent.FLAG_IMMUTABLE,
        )
        return Notification.Builder(appContext, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentIntent(open)
            .setDeleteIntent(broadcast(SWIPED))
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .build()
    }

    private fun broadcast(action: String) = PendingIntent.getBroadcast(
        appContext, 0, Intent(appContext, MaintenanceReceiver::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE,
    )

    companion object {
        const val CHANNEL = "maintenance"
        const val NOTIFICATION = 2
        const val SWIPED = "com.veszelovszki.car.MAINTENANCE_SWIPED"
        const val RUNS_OUT = "com.veszelovszki.car.SNOOZE_RUNS_OUT"
        private const val SNOOZES = "snoozes"

        private fun createChannel(context: Context) = context.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Maintenance", NotificationManager.IMPORTANCE_LOW))

        /** Whether Android would show the dot. The owner can turn it off there in three places. */
        fun canShowDot(context: Context): Boolean {
            createChannel(context)
            val notifications = context.getSystemService(NotificationManager::class.java)
            val channel = notifications.getNotificationChannel(CHANNEL)
            return notifications.areNotificationsEnabled() && channel.importance != NotificationManager.IMPORTANCE_NONE && channel.canShowBadge()
        }
    }
}

/** A swipe, a snooze that ran out, and whatever loses notifications and alarms or moves the clock. */
class MaintenanceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val pending = goAsync()
        thread(name = "maintenance") {
            try {
                val maintenance = Car.get(context).maintenance
                if (action == MaintenanceWatch.SWIPED) maintenance.snoozeAll() else maintenance.update()
            } catch (e: RuntimeException) {
                AppState.log("Maintenance: ${e.javaClass.simpleName}")
            } finally {
                pending?.finish()
            }
        }
    }
}
