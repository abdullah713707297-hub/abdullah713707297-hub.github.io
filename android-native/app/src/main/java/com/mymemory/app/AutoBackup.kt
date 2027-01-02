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

    /* النسخ الاحتياطي صار يدويًا بالكامل — ما فيه نسخة تلقائية ولا جدولة. */
    fun enabled(c: Context): Boolean = false

    fun lastRun(c: Context): Long = c.getSharedPreferences("mm", Context.MODE_PRIVATE).getLong("auto_bk_at", 0L)

    /** النسخ يدوي: نلغي أي موعد قديم وما نجدول شي. */
    fun scheduleNext(c: Context) {
        cancel(c)
    }

    fun cancel(c: Context) {
        try {
            val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val i = Intent(c, AutoBackupReceiver::class.java).setAction(ACTION)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            am.cancel(PendingIntent.getBroadcast(c, 9911, i, flags))
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup cancel failed $e")
        }
    }

    @Suppress("unused")
    private fun scheduleNextLegacy(c: Context) {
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

    /* مفتاح التشغيل التلقائي انشال من الواجهة — أي محاولة تشغيل تلغي الجدول فقط. */
    fun setEnabled(c: Context, on: Boolean) {
        c.getSharedPreferences("mm", Context.MODE_PRIVATE).edit().putBoolean("auto_bk", false).apply()
        cancel(c)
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
        val name = if (isBase) "نسخة-الأساس-$stamp.mmbackup" else "نسخة-إضافة-$stamp.mmbackup"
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
                    put(MediaStore.MediaColumns.RELATIVE_PATH, if (REL.endsWith("/")) REL else "$REL/")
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
                    verifyLocation(c, uri, name)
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
            val treeSince = sp.getLong("tree_since", 0L)
            val treeN = try { TreeBackup.write(c, raw, treeSince) } catch (e: Exception) {
                android.util.Log.i("MyMemory", "tree backup failed $e"); 0
            }
            sp.edit().putString("auto_chain", org.json.JSONArray(chain).toString())
                .putLong("auto_since", System.currentTimeMillis())
                .putLong("tree_since", System.currentTimeMillis())
                .putLong("auto_bk_at", System.currentTimeMillis()).apply()
            android.util.Log.i("MyMemory", "tree backup wrote " + treeN + " files into " + TreeBackup.ROOT)
            prune(c)
            android.util.Log.i("MyMemory", "auto backup wrote $name base=$isBase chain=${chain.size}")
            "OK: $name"
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup failed $e")
            "ERR: ${e.message}"
        }
    }


    /** يتأكد أن الملف انكتب داخل مجلد النسخ الاحتياطية فعلًا؛ لو طلع في مكان ثاني ينقله. */
    fun verifyLocation(c: Context, uri: android.net.Uri, name: String) {
        try {
            val res = c.contentResolver
            var actual = ""
            res.query(uri, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)?.use { cur ->
                if (cur.moveToFirst()) actual = cur.getString(0) ?: ""
            }
            android.util.Log.i("MyMemory", "auto backup path=" + actual + " name=" + name)
            val want = "Download/ذاكرتي/النسخ الاحتياطية/"
            if (actual.replace("//", "/").trimEnd('/') == want.trimEnd('/')) return
            /* انكتب في مكان غلط: ننسخه للمكان الصح ونحذف الأصل */
            val v = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream")
                put(MediaStore.MediaColumns.RELATIVE_PATH, want)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val fixed = res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return
            res.openInputStream(uri)?.use { input ->
                res.openOutputStream(fixed)?.use { out -> input.copyTo(out) }
            }
            res.update(fixed, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            res.delete(uri, null, null)
            android.util.Log.i("MyMemory", "auto backup moved to " + want)
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup verify failed " + e)
        }
    }

    /* اسم ملف نسخة: نسخة- (اليدوي) أو تلقائي- (نسخ قديمة من إصدارات سابقة) */
    fun isBackupName(n: String): Boolean =
        n.endsWith(".mmbackup") && (n.startsWith("نسخة-") || n.startsWith("تلقائي-"))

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
                /* نقبل الاسمين: نسخة- (اليدوي الجديد) وتلقائي- (نسخ المستخدم القديمة) */
                val sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND (" +
                    MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ? OR " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?)"
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_ADDED),
                    sel, arrayOf("$REL%", "نسخة-%", "تلقائي-%"), null)?.use { cur ->
                    while (cur.moveToNext()) {
                        val n = cur.getString(0) ?: continue
                        arr.put(org.json.JSONObject().put("name", n).put("size", cur.getLong(1))
                            .put("date", cur.getLong(2) * 1000))
                    }
                }
            } catch (e: Exception) { }
        } else {
            folder().listFiles { f -> f.isFile && isBackupName(f.name) }?.forEach {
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
        val files = folder().listFiles { f -> f.isFile && isBackupName(f.name) }
            ?.sortedByDescending { it.lastModified() } ?: return 0
        var removed = 0
        files.drop(KEEP).forEach { if (it.delete()) removed++ }
        return removed
    }

}

class AutoBackupReceiver : BroadcastReceiver() {
    /* موعد قديم ممكن يوصل من نسخة سابقة: نلغيه وما نسوي أي نسخة. النسخ يدوي فقط. */
    override fun onReceive(c: Context, intent: Intent) {
        try { AutoBackup.cancel(c) } catch (e: Exception) {
            android.util.Log.i("MyMemory", "auto backup receiver $e")
        }
    }
}

/** بعد إعادة تشغيل الجوال: نرجّع جدول النسخ التلقائي (١٢ الظهر و١٢ الليل). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != "android.intent.action.QUICKBOOT_POWERON") return
        try { AutoBackup.cancel(c) } catch (e: Exception) { }
    }
}

/**
 * نسخة مقروءة في مجلد «My Memory Backup» بالثمانية مجلدات:
 * Texts, Images, Files, Videos, Recordings, Links, Favorites, Encrypted.
 * كل عنصر جديد ينكتب مرة وحدة (إضافة الجديد فقط)، والمقفّل يبقى مشفّرًا.
 */
object TreeBackup {
    const val ROOT = "Download/My Memory Backup"
    /** الأقسام بالعربي — التطبيق عربي أولًا */
    val SECTIONS = listOf("النصوص", "الصور", "الملفات", "الفيديوهات", "التسجيلات", "الروابط", "المفضلة", "المشفرة")
    /** أسماء الأقسام في النسخ القديمة (إنجليزي) — تُقرأ عند الاسترجاع حتى ما تضيع نسخه السابقة */
    private val LEGACY = mapOf(
        "Texts" to "النصوص", "Images" to "الصور", "Files" to "الملفات", "Videos" to "الفيديوهات",
        "Recordings" to "التسجيلات", "Links" to "الروابط", "Favorites" to "المفضلة", "Encrypted" to "المشفرة")

    fun sectionFor(kind: String): String = when (kind) {
        "note", "code" -> "النصوص"
        "link" -> "الروابط"
        "image" -> "الصور"
        "video" -> "الفيديوهات"
        "audio" -> "التسجيلات"
        "secret" -> "المشفرة"
        else -> "الملفات"
    }

    /** نوع العنصر من اسم القسم، عربي أو إنجليزي قديم */
    private fun kindFor(sec: String): String = when (sec) {
        "النصوص", "Texts" -> "note"
        "الروابط", "Links" -> "link"
        "المشفرة", "Encrypted" -> "secret"
        "الصور", "Images" -> "image"
        "الفيديوهات", "Videos" -> "video"
        "التسجيلات", "Recordings" -> "audio"
        else -> "file"
    }

    fun safeName(s: String): String {
        var t = s.replace(Regex("[\\\\/:*?\"<>|\\n\\r\\t]+"), "-").trim()
        if (t.isEmpty()) t = "بدون-عنوان"
        if (t.length > 70) t = t.substring(0, 70)
        return t
    }

    private fun flat(p: String) = p.replace("/", "_")

    /** يكتب الجديد فقط. يرجع عدد الملفات المكتوبة. */
    private val README = mapOf(
        "النصوص" to "نصوصك وملاحظاتك من ذاكرتي — كل ملف نصي فيه العنوان ثم المحتوى.",
        "الصور" to "صورك من ذاكرتي.",
        "الملفات" to "ملفاتك من ذاكرتي (PDF ومستندات وغيرها).",
        "الفيديوهات" to "فيديوهاتك من ذاكرتي.",
        "التسجيلات" to "تسجيلاتك الصوتية من ذاكرتي.",
        "الروابط" to "روابطك — كل ملف فيه العنوان ثم الرابط.",
        "المفضلة" to "قائمة المفضلة (المفضلة.txt).",
        "المشفرة" to "المحفوظات المشفّرة تبقى مشفّرة هنا، ما تنفتح إلا بكلمة سرك من داخل التطبيق."
    )

    /** ينشئ الثمانية مجلدات أول مرة، كل واحد فيه README صغير. */
    fun ensureFolders(c: Context) {
        for (sec in SECTIONS) {
            val body = "ذاكرتي — " + (README[sec] ?: "") + "\nهذا المجلد يتحدّث تلقائيًا كل ١٢ ساعة.\n"
            put(c, sec, "README.txt", body.toByteArray(Charsets.UTF_8), "text/plain")
        }
    }

    fun write(c: Context, snapshotJson: String, since: Long): Int {
        try { ensureFolders(c) } catch (e: Exception) { }
        var written = 0
        val o = org.json.JSONObject(snapshotJson)
        val items = o.optJSONArray("items") ?: return 0
        val favs = StringBuilder()
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            val ts = AutoBackup.parseTs(it.optString("created_at"))
            val isNew = ts == 0L || ts > since
            val kind = it.optString("kind", "note")
            val title = it.optString("title").ifEmpty { it.optString("file_name") }
            if (it.optBoolean("favorite", false) && isNew) favs.append("- ").append(title).append('\n')
            if (!isNew) continue
            val sec = sectionFor(kind)
            val ok = when (kind) {
                "note", "code" -> {
                    val body = it.optString("body")
                    val txt = title + "\n\n" + body
                    put(c, sec, safeName(title) + ".txt", txt.toByteArray(Charsets.UTF_8), "text/plain")
                }
                "link" -> {
                    val txt = title + "\n\n" + it.optString("url")
                    put(c, sec, safeName(title) + ".txt", txt.toByteArray(Charsets.UTF_8), "text/plain")
                }
                "secret" -> {
                    val j = org.json.JSONObject().apply {
                        put("title", title); put("hint", it.optString("secret_hint"))
                        put("cipher", it.optString("secret_cipher")); put("iv", it.optString("secret_iv"))
                    }
                    put(c, sec, safeName(title) + ".json", j.toString().toByteArray(Charsets.UTF_8), "application/json")
                }
                else -> {
                    val name = safeName(it.optString("file_name").ifEmpty { title })
                    val src = File(c.filesDir, "app/" + flat(it.optString("file_path")))
                    if (src.exists() && src.length() > 0L) {
                        putStream(c, sec, name, src, it.optString("file_mime").ifEmpty { "application/octet-stream" })
                    } else {
                        /* ما فيه ملف مرفق: نكتب بياناته الوصفية حتى ما يضيع العنصر عند الاسترجاع */
                        val meta = org.json.JSONObject().apply {
                            put("title", title); put("kind", kind)
                            put("body", it.optString("body")); put("url", it.optString("url"))
                            put("file_name", it.optString("file_name")); put("file_missing", true)
                        }
                        put(c, sec, safeName(title) + ".missing.json", meta.toString().toByteArray(Charsets.UTF_8), "application/json")
                    }
                }
            }
            if (ok) written++
        }
        if (favs.isNotEmpty()) appendFavs(c, favs.toString())
        return written
    }

    /** يضيف أسطر المفضلة الجديدة لملف واحد بلا تكرار. */
    private fun appendFavs(c: Context, add: String) {
        val name = "المفضلة.txt"
        val res = c.contentResolver
        val sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?"
        var old = ""
        var id: Long? = null
        try {
            res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID),
                sel, arrayOf("$ROOT/المفضلة/", name), null)?.use { cur ->
                if (cur.moveToFirst()) {
                    id = cur.getLong(0)
                    res.openInputStream(android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id!!))?.use {
                        old = it.readBytes().toString(Charsets.UTF_8)
                    }
                }
            }
        } catch (e: Exception) { }
        val have = old.lines().toHashSet()
        val fresh = add.lines().filter { it.isNotBlank() && !have.contains(it) }
        if (fresh.isEmpty()) return
        put(c, "المفضلة", name, (old + fresh.joinToString("\n") + "\n").toByteArray(Charsets.UTF_8), "text/plain")
    }

    private fun put(c: Context, section: String, name: String, bytes: ByteArray, mime: String): Boolean {
        return try {
            val res = c.contentResolver
            val rel = "$ROOT/$section"
            val sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?"
            var id: Long? = null
            res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID),
                sel, arrayOf("$rel/", name), null)?.use { cur -> if (cur.moveToFirst()) id = cur.getLong(0) }
            val uri = if (id != null) android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id!!)
            else {
                val v = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, if (rel.endsWith("/")) rel else "$rel/")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return false
            }
            res.openOutputStream(uri, "wt")?.use { it.write(bytes) } ?: return false
            res.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            true
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "tree write failed $section/$name $e")
            false
        }
    }

    /** يكتب ملفًا كبيرًا بالتدوير من المصدر بدون تحميله كله في الذاكرة. */
    private fun putStream(c: Context, section: String, name: String, src: File, mime: String): Boolean {
        return try {
            val res = c.contentResolver
            val rel = "$ROOT/$section"
            val sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?"
            var id: Long? = null
            res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID),
                sel, arrayOf("$rel/", name), null)?.use { cur -> if (cur.moveToFirst()) id = cur.getLong(0) }
            val uri = if (id != null) android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id!!)
            else {
                val v = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, if (rel.endsWith("/")) rel else "$rel/")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return false
            }
            res.openOutputStream(uri, "wt")?.use { out -> src.inputStream().use { it.copyTo(out, 1 shl 20) } } ?: return false
            res.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            true
        } catch (e: Exception) {
            android.util.Log.i("MyMemory", "tree stream write failed $section/$name $e")
            false
        }
    }

    /** يستعيد العناصر من المجلد المقروء. يرجع JSON فيه items جاهزة للواجهة. */
    fun restore(c: Context, policy: String): String {
        val out = org.json.JSONArray()
        val res = c.contentResolver
        val readDirs = SECTIONS.filter { it != "المفضلة" } + LEGACY.keys.filter { it != "Favorites" }
        for (sec in readDirs) {
            val k = kindFor(sec)
            val rel = "$ROOT/$sec/"
            try {
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME),
                    MediaStore.MediaColumns.RELATIVE_PATH + "=?", arrayOf(rel), null)?.use { cur ->
                    while (cur.moveToNext()) {
                        val id = cur.getLong(0)
                        val name = cur.getString(1) ?: continue
                        if (name == "README.txt") continue
                        val uri = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id)
                        val item = org.json.JSONObject()
                        val title = name.substringBeforeLast('.')
                        if (name.endsWith(".missing.json")) {
                            /* عنصر بلا ملف: نرجعه كما هو ونعلّم أن ملفه غير موجود */
                            val j = try { org.json.JSONObject(res.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: "{}") } catch (e: Exception) { org.json.JSONObject() }
                            val mk = j.optString("kind").ifEmpty { kindFor(sec) }
                            item.put("kind", mk).put("title", j.optString("title", title))
                                .put("body", j.optString("body")).put("url", j.optString("url"))
                                .put("file_name", j.optString("file_name")).put("file_missing", true)
                            out.put(item)
                            continue
                        }
                        when (k) {
                            "note", "link" -> {
                                val text = res.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
                                val body = text.substringAfter("\n\n", "")
                                item.put("kind", k)
                                item.put("title", title)
                                if (k == "link") item.put("url", body.trim()) else item.put("body", body)
                            }
                            "secret" -> {
                                val j = try { org.json.JSONObject(res.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: "{}") } catch (e: Exception) { org.json.JSONObject() }
                                item.put("kind", "secret").put("title", j.optString("title", title))
                                    .put("secret_hint", j.optString("hint")).put("secret_cipher", j.optString("cipher"))
                                    .put("secret_iv", j.optString("iv"))
                            }
                            else -> {
                                val kind = k
                                val target = File(c.filesDir, "app/" + System.currentTimeMillis() + "_" + name.replace("/", "_"))
                                target.parentFile?.mkdirs()
                                res.openInputStream(uri)?.use { input -> target.outputStream().use { o -> input.copyTo(o) } }
                                item.put("kind", kind).put("title", title).put("file_name", name)
                                    .put("file_path", target.name).put("file_size", target.length())
                                    .put("file_mime", when (kind) { "image" -> "image/*"; "video" -> "video/*"; "audio" -> "audio/*"; else -> "application/octet-stream" })
                            }
                        }
                        out.put(item)
                    }
                }
            } catch (e: Exception) { android.util.Log.i("MyMemory", "tree restore $sec $e") }
        }
        return org.json.JSONObject().put("items", out).put("count", out.length()).toString()
    }
}
