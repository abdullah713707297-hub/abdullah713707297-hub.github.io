package com.mymemory.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.util.Base64

/** Proves the backup format on real files: round trip, both recovery paths,
 *  wrong secrets, tamper detection, and a file big enough to cross many chunks. */
class ArchiveTest {

    private val iters = 5000

    private fun b64(b: ByteArray) = Base64.getEncoder().encodeToString(b)
    private fun unb64(s: String) = Base64.getDecoder().decode(s)

    private fun wrap(type: String, secret: String, key: ByteArray): JSONObject {
        val salt = Crypto.random(16)
        val kek = Crypto.pbkdf2(secret, salt, iters)
        val (iv, ct) = Crypto.wrap(key, kek)
        return JSONObject().put("type", type).put("salt", b64(salt)).put("iv", b64(iv))
            .put("ct", b64(ct)).put("iters", iters)
    }

    private fun write(dir: File, files: List<Pair<String, ByteArray>>, password: String?, answer: String?): Pair<File, ByteArray> {
        val key = Crypto.random(32)
        val header = JSONObject().apply {
            put("app", "mymemory"); put("format", 3)
            val man = JSONArray()
            files.forEach { f -> man.put(JSONObject().put("path", f.first).put("size", f.second.size)) }
            put("files", man)
            put("total_bytes", files.sumOf { it.second.size.toLong() })
            val wraps = JSONArray()
            if (password != null) wraps.put(wrap("password", password, key))
            if (answer != null) wraps.put(wrap("answer", Crypto.normalizeAnswer(answer), key).put("question", "مدينتك؟"))
            put("wraps", wraps)
        }
        val f = File(dir, "backup.mmbak")
        ArchiveWriter(FileOutputStream(f), header.toString(), key).use { w ->
            files.forEach { w.writeFile(ByteArrayInputStream(it.second)) { } }
        }
        return f to key
    }

    private fun unwrapKey(header: JSONObject, password: String?, answer: String?): ByteArray? {
        val wraps = header.optJSONArray("wraps") ?: return null
        for (i in 0 until wraps.length()) {
            val w = wraps.getJSONObject(i)
            val secret = when (w.optString("type")) {
                "password" -> password
                "answer" -> answer?.let { Crypto.normalizeAnswer(it) }
                else -> null
            } ?: continue
            val kek = Crypto.pbkdf2(secret, unb64(w.getString("salt")), w.optInt("iters"))
            Crypto.unwrap(unb64(w.getString("iv")), unb64(w.getString("ct")), kek)?.let { return it }
        }
        return null
    }

    private fun readAll(f: File, key: ByteArray, files: List<Pair<String, ByteArray>>): List<ByteArray> {
        val reader = ArchiveReader(f)
        reader.readHeader()
        assertTrue("HMAC must verify", reader.verify(key))
        val out = ArrayList<ByteArray>()
        reader.openBody(key).use { body ->
            files.forEach { (_, expected) ->
                val buf = ByteArray(expected.size)
                var read = 0
                while (read < expected.size) {
                    val n = body.read(buf, read, expected.size - read)
                    if (n < 0) break
                    read += n
                }
                out.add(buf)
            }
        }
        return out
    }

    @Test
    fun roundTripWithPassword() {
        val dir = java.nio.file.Files.createTempDirectory("mm").toFile()
        val big = ByteArray(700_000) { (it % 251).toByte() }
        val files = listOf("a/one.txt" to "مرحبا".toByteArray(), "b/big.bin" to big, "c/three.jpg" to ByteArray(3) { 7 })
        val (f, key) = write(dir, files, "pass1234", null)
        val h = ArchiveReader(f).readHeader()
        val got = unwrapKey(h, "pass1234", null)
        assertNotNull(got); assertArrayEquals(key, got!!)
        val bodies = readAll(f, got!!, files)
        files.forEachIndexed { i, (_, b) -> assertArrayEquals(b, bodies[i]) }
        assertNull("wrong password must not open", unwrapKey(h, "nope", null))
        dir.deleteRecursively()
    }

    @Test
    fun recoversWithSecurityAnswerSpellingVariants() {
        val dir = java.nio.file.Files.createTempDirectory("mm").toFile()
        val files = listOf("x.txt" to "data".toByteArray())
        val (f, key) = write(dir, files, "pw", "المدينة المنورة")
        val h = ArchiveReader(f).readHeader()
        val got = unwrapKey(h, null, "المدينه المنوره ")
        assertNotNull("normalized answer must unwrap the key", got)
        assertArrayEquals(key, got!!)
        assertNull(unwrapKey(h, null, "جدة"))
        dir.deleteRecursively()
    }

    @Test
    fun tamperedFileIsRejected() {
        val dir = java.nio.file.Files.createTempDirectory("mm").toFile()
        val files = listOf("a.txt" to ByteArray(2048) { 1 })
        val (f, key) = write(dir, files, "pw", null)
        val bytes = f.readBytes()
        bytes[bytes.size / 2] = (bytes[bytes.size / 2] + 1).toByte()
        f.writeBytes(bytes)
        val reader = ArchiveReader(f)
        reader.readHeader()
        assertFalse("a flipped byte must fail the HMAC", reader.verify(key))
        dir.deleteRecursively()
    }

    @Test
    fun answerNormalization() {
        assertEquals("المدينه المنوره", Crypto.normalizeAnswer("  المدينة  المنورة "))
        assertEquals("ali", Crypto.normalizeAnswer("ALI"))
        assertEquals("مصطفي", Crypto.normalizeAnswer("مصطفى"))
    }
}
