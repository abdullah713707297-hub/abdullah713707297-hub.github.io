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
        val next = nextNoonOrMidnight(System.currentTimeMillis())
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

    /** أقرب ١٢:٠٠ ظهرًا أو ١٢:٠٠ منتصف الليل بالتوقيت المحلي. */
    fun nextNoonOrMidnight(now: Long): Long {
        val cal = java.util.Calendar.getInstance()
        cal.timeInMillis = now
        val c0 = java.util.Calendar.getInstance().apply {
            timeInMillis = now
            set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0)
            set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
        }
        val midnight = c0.timeInMillis
        val noon = midnight + 12L * 60 * 60 * 1000
        val nextMidnight = midnight + 24L * 60 * 60 * 1000
        return when {
            now < noon -> noon
            now < nextMidnight -> nextMidnight
            else -> nextMidnight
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

    /** يبني النسخة الآن في مجلد Download/ذاكرتي-نسخ العام. يرجع "OK:..." أو "NO_DATA"/"ERR:...".
     *  أول مرة: نسخة أساس كاملة. بعدها: نسخة إضافية فيها الجديد بس (ملفات ومقتنيات). */
    fun runNow(c: Context): String {
        val snap = File(c.filesDir, "app/snapshot.json")
        if (!snap.exists() || snap.length() < 10L) return "NO_DATA"
        val sp = c.getSharedPreferences("mm", Context.MODE_PRIVATE)
        val since = sp.getLong("auto_since", 0L)
        val chain = readChain(c)
        val isBase = chain.isEmpty()
        val stamp = SimpleDateFormat("yyyy-MM-dd_HHmmss", Locale.US).format(Date())
        val name = if (isBase) "تلقائي-الأساس-$stamp.mmbackup" else "تلقائي-إضافة-$stamp.mmbackup"
        val raw = String(snap.readBytes(), Charsets.UTF_8)
        val email = try {
            val o = org.json.JSONObject(raw)
            o.optString("account_email").ifEmpty { o.optString("email") }
        } catch (e: Exception) { "" }
        val appData = if (isBase) raw else newerOnly(raw, since)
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
                        BackupEngine(c).writeBackup(out, null, null, null, appData, null, email,
                            if (isBase) null else since) { _, _, _ -> }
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
                    BackupEngine(c).writeBackup(fos, null, null, null, appData, null, email,
                        if (isBase) null else since) { _, _, _ -> }
                }
            }
            chain.add(name)
            sp.edit().putString("auto_chain", org.json.JSONArray(chain).toString())
                .putLong("auto_since", System.currentTimeMillis())
                .putLong("auto_bk_at", System.currentTimeMillis()).apply()
            prune(c)
            android.util.Log.i("MyMemory", "auto backup wrote $name base=$isBase chain=${chain.size}")
            "OK: $name"
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup failed $e")
            "ERR: ${e.message}"
        }
    }

    fun readChain(c: Context): MutableList<String> {
        val raw = c.getSharedPreferences("mm", Context.MODE_PRIVATE).getString("auto_chain", "") ?: ""
        val out = ArrayList<String>()
        try {
            val a = org.json.JSONArray(if (raw.isEmpty()) "[]" else raw)
            for (i in 0 until a.length()) out.add(a.getString(i))
        } catch (e: Exception) { }
        return out
    }

    /** بيانات التطبيق للجديد بس: المقتنيات والمجلدات اللي انضافت بعد آخر نسخة. */
    fun newerOnly(raw: String, since: Long): String {
        return try {
            val o = org.json.JSONObject(raw)
            val out = org.json.JSONObject()
            o.keys().forEach { k ->
                if (k == "items" || k == "item_versions") {
                    val arr = o.optJSONArray(k) ?: org.json.JSONArray()
                    val kept = org.json.JSONArray()
                    for (i in 0 until arr.length()) {
                        val it = arr.optJSONObject(i) ?: continue
                        val ts = parseTs(it.optString("created_at"))
                        /* بدون تاريخ مقروء: نضمّه احتياطًا حتى ما يضيع شي */
                        if (ts == 0L || ts > since) kept.put(it)
                    }
                    out.put(k, kept)
                } else {
                    out.put(k, o.opt(k))
                }
            }
            out.toString()
        } catch (e: Exception) { raw }
    }

    fun parseTs(s: String): Long {
        if (s.isEmpty()) return 0L
        return try { java.time.OffsetDateTime.parse(s).toInstant().toEpochMilli() }
        catch (e: Exception) {
            try { java.time.Instant.parse(s).toEpochMilli() } catch (e2: Exception) { 0L }
        }
    }

    /** معلومات السلسلة للواجهة: الأساس والإضافات. */
    fun chainInfo(c: Context): String {
        val names = readChain(c)
        val arr = org.json.JSONArray()
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                val res = c.contentResolver
                val sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?"
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_ADDED),
                    sel, arrayOf("$REL%", "تلقائي-%"), null)?.use { cur ->
                    while (cur.moveToNext()) {
                        val n = cur.getString(0) ?: continue
                        arr.put(org.json.JSONObject().put("name", n).put("size", cur.getLong(1))
                            .put("date", cur.getLong(2) * 1000))
                    }
                }
            } catch (e: Exception) { }
        } else {
            folder().listFiles { f -> f.isFile && f.name.startsWith("تلقائي-") }?.forEach {
                arr.put(org.json.JSONObject().put("name", it.name).put("size", it.length()).put("date", it.lastModified()))
            }
        }
        return org.json.JSONObject().put("folder", folder().absolutePath)
            .put("files", arr).put("chain", org.json.JSONArray(names))
            .put("last", c.getSharedPreferences("mm", Context.MODE_PRIVATE).getLong("auto_bk_at", 0L))
            .toString()
    }

    /** استرجاع ملف واحد من السلسلة بالاسم (يرجّع نفس شكل restore). */
    fun restoreOne(c: Context, name: String, policy: String): String {
        if (Build.VERSION.SDK_INT >= 29) {
            val res = c.contentResolver
            val sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " = ?"
            res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.MediaColumns._ID), sel, arrayOf("$REL%", name), null)?.use { cur ->
                if (cur.moveToNext()) {
                    val uri = android.content.ContentUris.withAppendedId(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI, cur.getLong(0))
                    return BackupEngine(c).restore(uri, null, null, policy) { _, _, _ -> }.toString()
                }
            }
            throw IllegalStateException("ما لقينا $name")
        }
        val f = File(folder(), name)
        if (!f.exists()) throw IllegalStateException("ما لقينا $name")
        val uri = androidx.core.content.FileProvider.getUriForFile(c, c.packageName + ".fileprovider", f)
        return BackupEngine(c).restore(uri, null, null, policy) { _, _, _ -> }.toString()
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
                    else -> Reminders.show(c, "نسختك التلقائية جاهزة", "انحفظت في Download/ذاكرتي/النسخ الاحتياطية — انقلها برا الجوال.")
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

/** بعد إعادة تشغيل الجوال: نرجّع جدول النسخ التلقائي (١٢ الظهر و١٢ الليل). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != "android.intent.action.QUICKBOOT_POWERON") return
        try { AutoBackup.scheduleNext(c) } catch (e: Exception) { }
    }
}
