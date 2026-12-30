package com.mymemory.app

import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import javax.crypto.Cipher
import javax.crypto.CipherInputStream
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Backup file format MMBAK3 (streaming, multi-GB safe):
 *   "MMBAK3" | 4-byte header length (BE) | header JSON (UTF-8)
 *   | AES-256-CTR ciphertext of the concatenated file contents, in manifest order
 *   | 32-byte HMAC-SHA256 over everything above
 * Nothing is ever loaded whole into memory: files stream 64 KB at a time.
 */
object Archive {
    const val MAGIC = "MMBAK3"
    const val CHUNK = 64 * 1024
}

class ArchiveWriter(out: OutputStream, headerJson: String, key: ByteArray) : Closeable {
    private val os = out
    private val mac = Crypto.mac().apply { init(Crypto.hmacKey(key)) }
    private val cipher = Cipher.getInstance("AES/CTR/NoPadding").apply {
        init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(Crypto.ctrIv(key)))
    }

    init {
        val hb = headerJson.toByteArray(Charsets.UTF_8)
        writePlain(Archive.MAGIC.toByteArray(Charsets.US_ASCII))
        writePlain(byteArrayOf(
            ((hb.size ushr 24) and 0xff).toByte(),
            ((hb.size ushr 16) and 0xff).toByte(),
            ((hb.size ushr 8) and 0xff).toByte(),
            (hb.size and 0xff).toByte()))
        writePlain(hb)
    }

    private fun writePlain(b: ByteArray) { os.write(b); mac.update(b) }

    /** Streams one file's bytes into the encrypted body. */
    fun writeFile(input: InputStream, onChunk: (Long) -> Unit) {
        val buf = ByteArray(Archive.CHUNK)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            if (n == 0) continue
            val c = cipher.update(buf, 0, n)
            if (c != null && c.isNotEmpty()) writePlain(c)
            onChunk(n.toLong())
        }
    }

    override fun close() {
        val tail = cipher.doFinal()
        if (tail != null && tail.isNotEmpty()) writePlain(tail)
        os.write(mac.doFinal())
        os.flush()
        os.close()
    }
}

private class LimitedStream(private val src: InputStream, private var left: Long) : InputStream() {
    override fun read(): Int {
        if (left <= 0) return -1
        val b = src.read(); if (b >= 0) left--; return b
    }
    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (left <= 0) return -1
        val n = src.read(b, off, minOf(len.toLong(), left).toInt())
        if (n > 0) left -= n
        return n
    }
    override fun close() { src.close() }
}

class ArchiveReader(private val file: File) {
    var lastMacMine: String = ""
    var lastMacFile: String = ""
    var lastBody: Long = 0
    var header: JSONObject? = null
        private set
    private var dataOffset = 0L

    fun readHeader(): JSONObject {
        FileInputStream(file).use { fis ->
            val magic = ByteArray(6)
            if (fis.read(magic) != 6 || String(magic, Charsets.US_ASCII) != Archive.MAGIC)
                throw IllegalStateException("الملف مو نسخة ذاكرتي")
            val lb = ByteArray(4)
            if (fis.read(lb) != 4) throw IllegalStateException("الملف تالف")
            val len = ((lb[0].toInt() and 0xff) shl 24) or ((lb[1].toInt() and 0xff) shl 16) or
                      ((lb[2].toInt() and 0xff) shl 8) or (lb[3].toInt() and 0xff)
            if (len <= 0 || len > 8 * 1024 * 1024) throw IllegalStateException("ترويسة الملف غير صالحة")
            val hb = ByteArray(len)
            var read = 0
            while (read < len) { val n = fis.read(hb, read, len - read); if (n < 0) break; read += n }
            header = JSONObject(String(hb, Charsets.UTF_8))
            dataOffset = 6L + 4 + len
        }
        return header!!
    }

    /** Verifies the HMAC over header + ciphertext before anything is written. */
    fun verify(key: ByteArray): Boolean {
        val mac = Crypto.mac().apply { init(Crypto.hmacKey(key)) }
        val total = file.length()
        val body = total - 32
        if (body <= dataOffset) return false
        FileInputStream(file).use { fis ->
            val buf = ByteArray(Archive.CHUNK)
            var seen = 0L
            while (seen < body) {
                val want = minOf(Archive.CHUNK.toLong(), body - seen).toInt()
                val n = fis.read(buf, 0, want)
                if (n < 0) break
                mac.update(buf, 0, n); seen += n
            }
            val tag = ByteArray(32)
            var r = 0
            while (r < 32) { val n = fis.read(tag, r, 32 - r); if (n < 0) break; r += n }
            val mine = mac.doFinal()
            lastMacMine = mine.joinToString("") { "%02x".format(it) }
            lastMacFile = tag.joinToString("") { "%02x".format(it) }
            lastBody = body
            return r == 32 && mine.contentEquals(tag)
        }
    }

    fun openBody(key: ByteArray): InputStream {
        val fis = FileInputStream(file)
        var skipped = 0L
        while (skipped < dataOffset) { val n = fis.skip(dataOffset - skipped); if (n <= 0) break; skipped += n }
        val bodyLen = file.length() - 32 - dataOffset
        val cipher = Cipher.getInstance("AES/CTR/NoPadding").apply {
            init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(Crypto.ctrIv(key)))
        }
        return CipherInputStream(LimitedStream(fis, bodyLen), cipher)
    }
}
