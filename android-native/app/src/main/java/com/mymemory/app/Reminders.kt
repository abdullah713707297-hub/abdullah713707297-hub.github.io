package com.mymemory.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

/** Local reminders: a note the person asked to be reminded about, and the weekly backup nudge. */
object Reminders {
    const val CHANNEL = "reminders"

    fun ensureChannel(c: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "التذكيرات", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "تذكير بملاحظة، وتذكير بالنسخة الاحتياطية"
                })
        }
    }

    fun show(c: Context, title: String, body: String) {
        ensureChannel(c)
        val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val open = PendingIntent.getActivity(
            c, 0, Intent(c, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            android.app.Notification.Builder(c, CHANNEL)
        else @Suppress("DEPRECATION") android.app.Notification.Builder(c)
        val b = n.setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(android.app.Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(open)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b.setChannelId(CHANNEL)
        nm.notify((System.currentTimeMillis() % 100000).toInt(), b.build())
        android.util.Log.i("MyMemory", "notification: $title / $body")
    }

    fun schedule(c: Context, id: String, title: String, body: String, atMillis: Long) {
        ensureChannel(c)
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = pending(c, id, title, body)
        val exact = if (Build.VERSION.SDK_INT >= 31) am.canScheduleExactAlarms() else true
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi)
        else am.set(AlarmManager.RTC_WAKEUP, atMillis, pi)
        android.util.Log.i("MyMemory", "reminder $id at $atMillis exact=$exact")
    }

    fun cancel(c: Context, id: String) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = pending(c, id, "", "")
        am.cancel(pi)
    }

    private fun pending(c: Context, id: String, title: String, body: String): PendingIntent {
        val i = Intent(c, ReminderReceiver::class.java).apply {
            action = "com.mymemory.app.REMIND"
            putExtra("id", id)
            putExtra("title", title)
            putExtra("body", body)
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(c, id.hashCode(), i, flags)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val title = intent.getStringExtra("title").orEmpty().ifEmpty { "ذاكرتي" }
        val body = intent.getStringExtra("body").orEmpty().ifEmpty { "عندك تذكير" }
        Reminders.show(c, title, body)
    }
}
