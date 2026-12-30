package com.mymemory.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * نسخة احتياطية تلقائية كل أسبوع، على الجهاز فقط:
 * - تُكتب في مجلد Download/ذاكرتي-نسخ (مقروء لو نسخت الجوال أو أرسلته).
 * - بلا كلمة سر (كلمة السر تُحفظ إما نص صريح وهو ممنوع، أو مقفلة بالجهاز فما تنفع لو ضاع).
 * - نحتفظ بأحدث نسختين فقط ونحذف الأقدم، فما تتراكم على الجوال.
 */
object AutoBackup {
    const val ACTION = "com.mymemory.app.AUTOBACKUP"
    private const val WEEK_MS = 7L * 24 * 60 * 60 * 1000
    const val KEEP = 2

    fun folder(): File {
        val dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val f = File(dl, "ذاكرتي-نسخ")
        if (!f.exists()) f.mkdirs()
        return f
    }

    fun enabled(c: Context): Boolean = c.getSharedPreferences("mm", Context.MODE_PRIVATE).getBoolean("auto_bk", true)

    fun lastRun(c: Context): Long = c.getSharedPreferences("mm", Context.MODE_PRIVATE).getLong("auto_bk_at", 0L)

    fun scheduleNext(c: Context) {
        val sp = c.getSharedPreferences("mm", Context.MODE_PRIVATE)
        if (!sp.getBoolean("auto_bk", true)) return
        val next = System.currentTimeMillis() + WEEK_MS
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val i = Intent(c, AutoBackupReceiver::class.java).setAction(ACTION)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pi = PendingIntent.getBroadcast(c, 9911, i, flags)
        try {
            if (Build.VERSION.SDK_INT >= 31 && am.canScheduleExactAlarms())
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
            else am.set(AlarmManager.RTC_WAKEUP, next, pi)
            sp.edit().putLong("auto_bk_next", next).apply()
            android.util.Log.i("MyMemory", "auto backup scheduled at $next")
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup schedule failed $e")
        }
    }

    fun setEnabled(c: Context, on: Boolean) {
        c.getSharedPreferences("mm", Context.MODE_PRIVATE).edit().putBoolean("auto_bk", on).apply()
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val i = Intent(c, AutoBackupReceiver::class.java).setAction(ACTION)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pi = PendingIntent.getBroadcast(c, 9911, i, flags)
        if (on) scheduleNext(c) else am.cancel(pi)
    }

    /** يبني النسخة الآن. يرجع مسار الملف، أو نص الخطأ. */
    fun runNow(c: Context): String {
        val snap = File(c.filesDir, "app/snapshot.json")
        if (!snap.exists() || snap.length() < 10L) return "NO_DATA"
        val stamp = SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.US).format(Date())
        val out = File(folder(), "نسخة-$stamp.mmbackup")
        return try {
            val json = String(snap.readBytes(), Charsets.UTF_8)
            FileOutputStream(out).use { fos ->
                BackupEngine(c).writeBackup(fos, null, null, null, json, null,
                    (Regex("\"account_email\"\\s*:\\s*\"([^\"]*)\"").find(json)?.groupValues?.get(1)
                        ?: Regex("\"email\"\\s*:\\s*\"([^\"]*)\"").find(json)?.groupValues?.get(1) ?: "")) { _, _, _ -> }
            }
            prune()
            c.getSharedPreferences("mm", Context.MODE_PRIVATE).edit().putLong("auto_bk_at", System.currentTimeMillis()).apply()
            android.util.Log.i("MyMemory", "auto backup wrote ${out.absolutePath} ${out.length()}")
            out.absolutePath
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup failed $e")
            try { out.delete() } catch (x: Exception) { }
            "ERR: ${e.message}"
        }
    }

    /** يخلي أحدث KEEP نسخ تلقائية ويحذف الباقي. ما يمس النسخ اللي سوّاها المستخدم بنفسه. */
    fun prune(): Int {
        val files = folder().listFiles { f -> f.isFile && f.name.startsWith("نسخة-") && f.name.endsWith(".mmbackup") }
            ?.sortedByDescending { it.lastModified() } ?: return 0
        var removed = 0
        files.drop(KEEP).forEach { if (it.delete()) removed++ }
        return removed
    }
}

class AutoBackupReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val pending = goAsync()
        Thread {
            try {
                val path = AutoBackup.runNow(c)
                when {
                    path == "NO_DATA" -> Reminders.show(c, "ما قدرت أسوي النسخة التلقائية", "افتح ذاكرتي مرة وحدة عشان أجهز بيانات النسخة.")
                    path.startsWith("ERR") -> Reminders.show(c, "ما كملت النسخة التلقائية", "جرّب تسويها بنفسك من داخل التطبيق.")
                    else -> Reminders.show(c, "نسختك الأسبوعية جاهزة", "انحفظت في Download/ذاكرتي-نسخ — انقلها برا الجوال.")
                }
            } catch (e: Exception) {
                android.util.Log.i("MyMemory", "auto backup receiver $e")
            } finally {
                AutoBackup.scheduleNext(c)
                pending.finish()
            }
        }.start()
    }
}
