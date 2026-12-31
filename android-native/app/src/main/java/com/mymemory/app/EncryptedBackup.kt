package com.mymemory.app

import android.content.Context
import android.os.Environment
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.CipherInputStream
import javax.crypto.CipherOutputStream
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * نسخة مشفّرة على المجلدات الثمانية:
 * Download/My Memory Backup/{Texts,Images,Files,Videos,Recordings,Links,Favorites,Encrypted}
 *
 * - كل ملف يُشفّر بـAES-GCM بمفتاح مشتق من كلمة سر المستخدم (PBKDF2-HMAC-SHA256، 210000 دورة)
 *   والملح = SHA-256(البريد المسجّل + ثابت). لا يُخزَّن المفتاح ولا أي جزء منه داخل الملفات.
 * - اسم كل ملف مشفّر عشوائي (Base32) بامتداد .mmb، فلا يدل على المحتوى.
 * - فهرس واحد مشفّر (Encrypted/index.mmb) يحمل الأسماء والأحجام والأصول، ولا يُقرأ بدون كلمة السر.
 * - التشفير يتم بالتدفق (CipherOutputStream) فلا تُحمَّل الفيديوهات كاملة في الذاكرة.
 */
object EncryptedBackup {

    const val ROOT_NAME = "My Memory Backup"
    val CATEGORIES = listOf("Texts", "Images", "Files", "Videos", "Recordings", "Links", "Favorites", "Encrypted")

    private const val MAGIC = "MMEB1"
    private const val ITER = 210_000
    private const val TAG_BITS = 128
    private const val INDEX_NAME = "index.mmb"

    private val rnd = SecureRandom()

    // ---------- مفاتيح ----------

    fun deriveKey(email: String, password: String): SecretKey {
        val salt = (email.trim().lowercase(Locale.ROOT) + "|mymemory-eb-v1").toByteArray(Charsets.UTF_8)
        val spec = PBEKeySpec(password.toCharArray(), salt, ITER, 256)
        val f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val raw = f.generateSecret(spec).encoded
        spec.clearPassword()
        return SecretKeySpec(raw, "AES")
    }

    // ---------- مواقع ----------

    fun rootDir(): File =
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), ROOT_NAME)

    fun ensureTree(): File {
        val r = rootDir()
        r.mkdirs()
        CATEGORIES.forEach { File(r, it).mkdirs() }
        return r
    }

    private fun categoryFor(path: String, mime: String?): String {
        val p = path.lowercase(Locale.ROOT)
        val m = (mime ?: "").lowercase(Locale.ROOT)
        return when {
            m.startsWith("image/") || p.matches(Regex(".*\\.(jpg|jpeg|png|webp|heic|gif|bmp)$")) -> "Images"
            m.startsWith("video/") || p.matches(Regex(".*\\.(mp4|mkv|mov|3gp|webm|avi)$")) -> "Videos"
            m.startsWith("audio/") || p.matches(Regex(".*\\.(m4a|mp3|aac|wav|ogg|opus|amr)$")) -> "Recordings"
            p.matches(Regex(".*\\.(txt|md|json|csv|xml|html|log)$")) -> "Texts"
            else -> "Files"
        }
    }

    private fun opaqueName(): String {
        val b = ByteArray(16)
        rnd.nextBytes(b)
        val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        val sb = StringBuilder()
        var buffer = 0
        var bits = 0
        for (byte in b) {
            buffer = (buffer shl 8) or (byte.toInt() and 0xFF)
            bits += 8
            while (bits >= 5) {
                sb.append(alphabet[(buffer shr (bits - 5)) and 31])
                bits -= 5
            }
        }
        if (bits > 0) sb.append(alphabet[(buffer shl (5 - bits)) and 31])
        return sb.toString()
    }

    // ---------- تشفير/فك تشفير ملف واحد ----------

    fun encryptFile(src: File, key: SecretKey, category: String): Pair<File, JSONObject> {
        val dir = File(ensureTree(), category).apply { mkdirs() }
        val out = File(dir, opaqueName() + ".mmb")
        val nonce = ByteArray(12).also { rnd.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(TAG_BITS, nonce))
        FileOutputStream(out).use { fos ->
            fos.write(MAGIC.toByteArray(Charsets.US_ASCII))
            fos.write(byteArrayOf(1))
            fos.write(nonce)
            CipherOutputStream(fos, cipher).use { cos ->
                FileInputStream(src).use { fis ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = fis.read(buf)
                        if (n <= 0) break
                        cos.write(buf, 0, n)
                    }
                }
            }
        }
        val meta = JSONObject()
            .put("original", src.absolutePath)
            .put("name", src.name)
            .put("size", src.length())
            .put("category", category)
            .put("stored", out.name)
            .put("nonce", android.util.Base64.encodeToString(nonce, android.util.Base64.NO_WRAP))
            .put("savedAt", SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(Date()))
        return out to meta
    }

    fun decryptToFile(stored: File, key: SecretKey, nonceB64: String, dest: File) {
        val nonce = android.util.Base64.decode(nonceB64, android.util.Base64.NO_WRAP)
        FileInputStream(stored).use { fis ->
            val magic = ByteArray(MAGIC.length)
            var read = 0
            while (read < magic.size) {
                val n = fis.read(magic, read, magic.size - read)
                if (n <= 0) throw IllegalStateException("ملف غير صالح")
                read += n
            }
            if (String(magic, Charsets.US_ASCII) != MAGIC) throw IllegalStateException("ملف غير معروف")
            if (fis.read() != 1) throw IllegalStateException("إصدار غير مدعوم")
            val nonce = ByteArray(12)
            var got = 0
            while (got < 12) {
                val n = fis.read(nonce, got, 12 - got)
                if (n <= 0) throw IllegalStateException("ملف تالف")
                got += n
            }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, nonce))
            dest.parentFile?.mkdirs()
            CipherInputStream(fis, cipher).use { cis ->
                FileOutputStream(dest).use { fos ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = cis.read(buf)
                        if (n <= 0) break
                        fos.write(buf, 0, n)
                    }
                }
            }
        }
    }

    // ---------- الفهرس ----------

    fun writeIndex(key: SecretKey, items: JSONArray): File {
        val dir = File(ensureTree(), "Encrypted").apply { mkdirs() }
        val tmp = File(dir, INDEX_NAME + ".tmp")
        val nonce = ByteArray(12).also { rnd.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(TAG_BITS, nonce))
        FileOutputStream(tmp).use { fos ->
            fos.write(MAGIC.toByteArray(Charsets.US_ASCII))
            fos.write(byteArrayOf(1))
            fos.write(nonce)
            CipherOutputStream(fos, cipher).use { it.write(items.toString().toByteArray(Charsets.UTF_8)) }
        }
        val target = File(dir, INDEX_NAME)
        tmp.renameTo(target)
        return target
    }

    fun readIndex(key: SecretKey): JSONArray {
        val f = File(File(rootDir(), "Encrypted"), INDEX_NAME)
        if (!f.exists()) return JSONArray()
        FileInputStream(f).use { fis ->
            fis.skip(MAGIC.length.toLong())
            fis.skip(1)
            val nonce = ByteArray(12)
            var read = 0
            while (read < 12) {
                val n = fis.read(nonce, read, 12 - read)
                if (n <= 0) throw IllegalStateException("فهرس تالف")
                read += n
            }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, nonce))
            val plain = CipherInputStream(fis, cipher).use { it.readBytes() }
            return JSONArray(String(plain, Charsets.UTF_8))
        }
    }
}
