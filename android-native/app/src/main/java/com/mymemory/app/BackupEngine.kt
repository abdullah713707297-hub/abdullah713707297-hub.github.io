package com.mymemory.app

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream

/** Streams the phone's own photos, videos, recordings and documents into the
 *  backup file, and puts them back at their original paths on restore. */
class BackupEngine(private val ctx: Context) {

    private val roots = listOf("DCIM", "Pictures", "Movies", "Music", "Download", "Documents",
        "Recordings", "Podcasts", "Alarms", "Ringtones", "Notifications")

    class Entry(val path: String, val size: Long)

    companion object {
        const val APP_PREFIX = "@app/"

        /** ab***@gmail.com — تلميح مخفي لإيميل صاحب النسخة */
        fun maskEmail(e: String): String {
            val at = e.indexOf('@')
            if (at <= 0) return "***"
            val head = e.substring(0, minOf(2, at))
            return head + "***" + e.substring(at)
        }
    }

    /** وقت آخر تعديل للملف، سواء كان على الجوال أو مرفق داخل التطبيق. */
    fun mtimeOf(e: Entry): Long =
        if (e.path.startsWith(APP_PREFIX)) File(ctx.filesDir, "app/" + e.path.removePrefix(APP_PREFIX)).lastModified()
        else File(e.path).lastModified()

    fun collect(onlyRoots: List<String>? = null): List<Entry> {
        val base = Environment.getExternalStorageDirectory()
        val out = ArrayList<Entry>()
        val wanted = if (onlyRoots == null || onlyRoots.isEmpty()) roots else roots.filter { onlyRoots.contains(it) }
        for (r in wanted) {
            val d = File(base, r)
            if (d.isDirectory) walk(d, out)
        }
        // in-app attachments live in the app's own storage
        val app = File(ctx.filesDir, "app")
        app.listFiles()?.forEach { if (it.isFile) out.add(Entry(APP_PREFIX + it.name, it.length())) }
        return out
    }


    /** Biggest files and byte-identical duplicates, for the clean-up screen.
     *  Read-only: nothing is deleted here. */
    fun scan(limit: Int = 25): JSONObject {
        val files = collect()
        val big = files.sortedByDescending { it.size }.take(limit)
        val bySize = files.groupBy { it.size }.filter { it.value.size > 1 && it.key > 64 * 1024 }
        val dupes = JSONArray()
        for ((size, group) in bySize) {
            val byHash = HashMap<String, MutableList<String>>()
            for (f in group) {
                val h = try { hashEdges(File(f.path)) } catch (e: Exception) { continue }
                byHash.getOrPut(h) { ArrayList() }.add(f.path)
            }
            for ((h, paths) in byHash) {
                if (paths.size > 1) {
                    val arr = JSONArray(); paths.forEach { arr.put(it) }
                    dupes.put(JSONObject().put("size", size).put("hash", h.take(16)).put("paths", arr))
                }
            }
        }
        val bigArr = JSONArray()
        big.forEach { bigArr.put(JSONObject().put("path", it.path).put("size", it.size)) }
        return JSONObject().put("big", bigArr).put("dupes", dupes)
    }

    private fun hashEdges(f: File): String {
        val md = java.security.MessageDigest.getInstance("SHA-256")
        val edge = 64 * 1024
        java.io.FileInputStream(f).use { input ->
            val head = ByteArray(minOf(edge.toLong(), f.length()).toInt())
            var read = 0
            while (read < head.size) { val n = input.read(head, read, head.size - read); if (n < 0) break; read += n }
            md.update(head)
            if (f.length() > edge) {
                val start = maxOf(0L, f.length() - edge)
                java.io.RandomAccessFile(f, "r").use { raf -> raf.seek(start); val tail = ByteArray(edge); raf.readFully(tail); md.update(tail) }
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    /** Deletes one file the user explicitly confirmed. */
    fun deleteOne(path: String): Boolean {
        if (path.startsWith(APP_PREFIX)) return false
        val f = File(path)
        if (!f.isFile) return false
        return f.delete()
    }

    private fun readEntry(path: String): InputStream =
        if (path.startsWith(APP_PREFIX)) FileInputStream(File(ctx.filesDir, "app/" + path.removePrefix(APP_PREFIX)))
        else FileInputStream(File(path))

    private fun walk(dir: File, out: MutableList<Entry>) {
        val kids = try { dir.listFiles() } catch (e: Exception) { null } ?: return
        for (f in kids) {
            if (f.name.startsWith(".")) continue
            if (f.isDirectory) { walk(f, out); continue }
            val len = try { f.length() } catch (e: Exception) { continue }
            if (len <= 0) continue
            out.add(Entry(f.absolutePath, len))
        }
    }

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

    private fun wrapEntry(type: String, kek: ByteArray, key: ByteArray): JSONObject {
        val (iv, ct) = Crypto.wrap(key, kek)
        return JSONObject().put("type", type).put("iv", b64(iv)).put("ct", b64(ct)).put("iters", 210000)
    }

    /** Writes the whole backup. Returns the number of phone files included. */
    fun writeBackup(target: OutputStream, password: String?, question: String?, answer: String?,
                    appData: String, rootsCsv: String? = null, accountEmail: String? = null,
                    since: Long? = null,
                    progress: (Long, Long, String) -> Unit): Int {
        val only = rootsCsv?.split(",")?.map { it.trim() }?.filter { it.isNotEmpty() }
        /* تزايدي: ملفات هذي المدة بس (النسخ التلقائية كل ١٢ ساعة) */
        val files = collect(only).filter { since == null || it.size == 0L || mtimeOf(it) > since }
        val total = files.sumOf { it.size }
        val key = Crypto.random(32)
        val header = JSONObject().apply {
            put("app", "mymemory"); put("format", 3)
            put("created_at", System.currentTimeMillis())
            put("app_data", JSONObject(appData))
            put("account_email", (accountEmail ?: "").trim().lowercase())
            put("since", since ?: 0L)
            put("total_bytes", total)
            val man = JSONArray()
            files.forEach { man.put(JSONObject().put("path", it.path).put("size", it.size)) }
            put("files", man)
            val wraps = JSONArray()
            if (!password.isNullOrEmpty()) {
                val salt = Crypto.random(16)
                val w = wrapEntry("password", Crypto.pbkdf2(password, salt), key)
                w.put("salt", b64(salt)); wraps.put(w)
            }
            if (!question.isNullOrEmpty() && !answer.isNullOrEmpty()) {
                val salt = Crypto.random(16)
                val w = wrapEntry("answer", Crypto.pbkdf2(Crypto.normalizeAnswer(answer), salt), key)
                w.put("salt", b64(salt)); w.put("question", question); wraps.put(w)
            }
            put("wraps", wraps)
            // no password and no question: the archive is not encrypted, so the
            // key travels in the header (same protection as a plain zip)
            if (wraps.length() == 0) put("key", b64(key))
        }
        ArchiveWriter(target, header.toString(), key).use { w ->
            var done = 0L
            for (f in files) {
                progress(done, total, f.path)
                var sent = 0L
                try {
                    readEntry(f.path).use { input ->
                        w.writeFile(input) { n -> sent += n; done += n; progress(done, total, f.path) }
                    }
                } catch (e: Exception) {
                    // unreadable file: keep the stream aligned with the manifest
                }
                if (sent < f.size) {
                    val pad = ByteArray(Archive.CHUNK)
                    var left = f.size - sent
                    val dummy = java.io.ByteArrayInputStream(ByteArray(0))
                    while (left > 0) {
                        val n = minOf(left, Archive.CHUNK.toLong()).toInt()
                        w.writeFile(java.io.ByteArrayInputStream(pad, 0, n)) { }
                        left -= n; done += n
                    }
                    progress(done, total, f.path)
                }
            }
            progress(total, total, "")
        }
        return files.size
    }

    fun keyFrom(header: JSONObject, password: String?, answer: String?): ByteArray? {
        val plainKey = header.optString("key", "")
        if (plainKey.isNotEmpty()) return Base64.decode(plainKey, Base64.NO_WRAP)
        val wraps = header.optJSONArray("wraps") ?: return null
        for (i in 0 until wraps.length()) {
            val w = wraps.getJSONObject(i)
            val type = w.optString("type")
            val secret = when (type) {
                "password" -> password
                "answer" -> answer?.let { Crypto.normalizeAnswer(it) }
                else -> null
            } ?: continue
            if (secret.isEmpty()) continue
            val salt = Base64.decode(w.getString("salt"), Base64.NO_WRAP)
            val iv = Base64.decode(w.getString("iv"), Base64.NO_WRAP)
            val ct = Base64.decode(w.getString("ct"), Base64.NO_WRAP)
            val kek = Crypto.pbkdf2(secret, salt, w.optInt("iters", 210000))
            Crypto.unwrap(iv, ct, kek)?.let { return it }
        }
        return null
    }

    fun question(header: JSONObject): String? {
        val wraps = header.optJSONArray("wraps") ?: return null
        for (i in 0 until wraps.length()) {
            val w = wraps.getJSONObject(i)
            if (w.optString("type") == "answer") return w.optString("question")
        }
        return null
    }

    private fun uniqueName(f: File): File {
        val dot = f.name.lastIndexOf('.')
        val stem = if (dot > 0) f.name.substring(0, dot) else f.name
        val ext = if (dot > 0) f.name.substring(dot) else ""
        var i = 1
        while (true) {
            val cand = File(f.parentFile, "$stem ($i)$ext")
            if (!cand.exists()) return cand
            i++
        }
    }

    private fun copyExactly(src: InputStream, out: OutputStream, size: Long, onBytes: (Long) -> Unit) {
        val buf = ByteArray(Archive.CHUNK)
        var left = size
        while (left > 0) {
            val n = src.read(buf, 0, minOf(left, Archive.CHUNK.toLong()).toInt())
            if (n < 0) break
            out.write(buf, 0, n); left -= n; onBytes(n.toLong())
        }
    }

    private fun skipExactly(src: InputStream, size: Long) {
        val buf = ByteArray(Archive.CHUNK)
        var left = size
        while (left > 0) {
            val n = src.read(buf, 0, minOf(left, Archive.CHUNK.toLong()).toInt())
            if (n < 0) break
            left -= n
        }
    }

    /** Restores into original paths. policy: "skip" | "overwrite" | "keepboth". */
    fun restore(uri: Uri, password: String?, answer: String?, policy: String,
                expectedEmail: String? = null,
                progress: (Long, Long, String) -> Unit): JSONObject {
        val tmp = File(ctx.cacheDir, "restore.mmbak")
        ctx.contentResolver.openInputStream(uri).use { input ->
            if (input == null) throw IllegalStateException("ما قدرنا نقرأ الملف")
            FileOutputStream(tmp).use { o -> input.copyTo(o, Archive.CHUNK) }
        }
        val reader = ArchiveReader(tmp)
        val header = reader.readHeader()
        val key = keyFrom(header, password, answer) ?: throw IllegalStateException("كلمة السر أو الجواب غلط")
        if (!reader.verify(key)) throw IllegalStateException(
            "الملف تالف — ما نلمس شي (size=${tmp.length()} body=${reader.lastBody} mine=${reader.lastMacMine.take(16)} file=${reader.lastMacFile.take(16)})")
        // النسخة ترجع بس لحسابها: نقارن الإيميل المطبّع، والنسخ القديمة اللي ما فيها إيميل ترجع عادي
        val backupEmail = header.optString("account_email", "").trim().lowercase()
        val wantEmail = (expectedEmail ?: "").trim().lowercase()
        if (backupEmail.isNotEmpty() && wantEmail.isNotEmpty() && backupEmail != wantEmail) {
            tmp.delete()
            return JSONObject().put("account_mismatch", true)
                .put("backup_email_masked", maskEmail(backupEmail))
                .put("written", 0).put("skipped", 0).put("failed", 0).put("files", 0)
        }
        val files = header.getJSONArray("files")
        val total = header.optLong("total_bytes", 0L)
        var written = 0
        var skipped = 0
        var failed = 0
        var done = 0L
        val appData = header.optJSONObject("app_data")
        val details = JSONArray()
        reader.openBody(key).use { body ->
            for (i in 0 until files.length()) {
                val e = files.getJSONObject(i)
                val path = e.getString("path")
                val size = e.getLong("size")
                val isApp = path.startsWith(APP_PREFIX)
                val target = if (isApp) File(ctx.filesDir, "app/" + path.removePrefix(APP_PREFIX)) else File(path)
                if (details.length() < 30) details.put(JSONObject().put("path", path).put("existed", target.exists()).put("policy", policy))
                var dest: File? = target
                if (target.exists()) {
                    dest = when (policy) {
                        "overwrite" -> target
                        "keepboth" -> uniqueName(target)
                        else -> null
                    }
                }
                try {
                    if (dest != null) {
                        dest.parentFile?.mkdirs()
                        FileOutputStream(dest).use { out -> copyExactly(body, out, size) { n -> done += n; progress(done, total, path) } }
                        written++
                    } else {
                        skipExactly(body, size); done += size; skipped++
                    }
                } catch (e2: Exception) {
                    failed++; skipExactly(body, size); done += size
                }
            }
        }
        tmp.delete()
        return JSONObject().put("details", details).put("written", written).put("skipped", skipped)
            .put("failed", failed).put("app_data", appData ?: JSONObject())
            .put("files", files.length())
    }
}
