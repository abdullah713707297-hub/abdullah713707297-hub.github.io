package com.mymemory.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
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
        val f = File(dl, "ذاكرتي/النسخ الاحتياطية")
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

    private const val REL = "Download/ذاكرتي/النسخ الاحتياطية"
    private val PROJ = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATE_ADDED)

    /** يبني النسخة الآن في مجلد Download/ذاكرتي-نسخ العام. يرجع "OK:..." أو "NO_DATA"/"ERR:...". */
    fun runNow(c: Context): String {
        val snap = File(c.filesDir, "app/snapshot.json")
        if (!snap.exists() || snap.length() < 10L) return "NO_DATA"
        val stamp = SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.US).format(Date())
        val name = "نسخة-$stamp.mmbackup"
        val json = String(snap.readBytes(), Charsets.UTF_8)
        val email = try {
            val o = org.json.JSONObject(json)
            o.optString("account_email").ifEmpty { o.optString("email") }
        } catch (e: Exception) { "" }
        return try {
            if (Build.VERSION.SDK_INT >= 29) {
                val res = c.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, REL)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return "ERR: ما قدرنا ننشئ الملف في مجلد التنزيلات"
                try {
                    res.openOutputStream(uri)?.use { out ->
                        BackupEngine(c).writeBackup(out, null, null, null, json, null, email) { _, _, _ -> }
                    } ?: throw java.io.IOException("openOutputStream null")
                    val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                    res.update(uri, done, null, null)
                } catch (e: Exception) {
                    try { res.delete(uri, null, null) } catch (x: Exception) { }
                    throw e
                }
            } else {
                val out = File(folder(), name)
                FileOutputStream(out).use { fos ->
                    BackupEngine(c).writeBackup(fos, null, null, null, json, null, email) { _, _, _ -> }
                }
            }
            prune(c)
            c.getSharedPreferences("mm", Context.MODE_PRIVATE).edit().putLong("auto_bk_at", System.currentTimeMillis()).apply()
            android.util.Log.i("MyMemory", "auto backup wrote $name")
            "OK: $name"
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup failed $e")
            "ERR: ${e.message}"
        }
    }

    /** عدد النسخ التلقائية الموجودة فعلًا في مجلد التنزيلات العام. */
    fun count(c: Context): Int {
        if (Build.VERSION.SDK_INT >= 29) {
            return try {
                val res = c.contentResolver
                val sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?"
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, PROJ, sel, arrayOf("$REL%", "نسخة-%"), null)?.use { it.count } ?: 0
            } catch (e: Exception) { 0 }
        }
        return folder().listFiles { f -> f.isFile && f.name.startsWith("نسخة-") }?.size ?: 0
    }

    /** يخلي أحدث KEEP نسخ تلقائية ويحذف الباقي. ما يمس النسخ اللي سوّاها المستخدم بنفسه. */
    fun prune(c: Context): Int {
        if (Build.VERSION.SDK_INT >= 29) {
            return try {
                val res = c.contentResolver
                val sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?"
                val rows = mutableListOf<Pair<Long, Long>>()
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, PROJ, sel, arrayOf("$REL%", "نسخة-%"),
                    MediaStore.MediaColumns.DATE_ADDED + " DESC")?.use { cur ->
                    while (cur.moveToNext()) rows.add(cur.getLong(0) to cur.getLong(2))
                }
                var removed = 0
                rows.drop(KEEP).forEach { (id, _) ->
                    val uri = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id)
                    if (res.delete(uri, null, null) > 0) removed++
                }
                removed
            } catch (e: Exception) { 0 }
        }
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
