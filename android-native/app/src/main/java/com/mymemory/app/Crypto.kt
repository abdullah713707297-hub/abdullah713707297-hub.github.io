package com.mymemory.app

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** Key handling for the backup file: one random file key, wrapped twice —
 *  once with the user's password, once with the normalized security answer.
 *  Neither password nor answer is ever stored, only PBKDF2 salts and GCM blobs. */
object Crypto {
    private val rnd = SecureRandom()
    fun random(n: Int) = ByteArray(n).also { rnd.nextBytes(it) }

    fun pbkdf2(pass: String, salt: ByteArray, iters: Int = 210000): ByteArray {
        val spec = PBEKeySpec(pass.toCharArray(), salt, iters, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    fun wrap(fileKey: ByteArray, kek: ByteArray): Pair<ByteArray, ByteArray> {
        val iv = random(12)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(kek, "AES"), GCMParameterSpec(128, iv))
        return iv to c.doFinal(fileKey)
    }

    fun unwrap(iv: ByteArray, ct: ByteArray, kek: ByteArray): ByteArray? = try {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(kek, "AES"), GCMParameterSpec(128, iv))
        c.doFinal(ct)
    } catch (e: Exception) { null }

    /** Answer normalization so "المدينة المنورة " and "المدينه المنوره" match. */
    fun normalizeAnswer(s: String): String {
        var t = s.trim().lowercase()
        t = t.replace(Regex("[\u064B-\u0652\u0670\u0640]"), "")
        t = t.replace('\u0623', '\u0627').replace('\u0625', '\u0627').replace('\u0622', '\u0627')
        t = t.replace('\u0649', '\u064A').replace('\u0629', '\u0647')
        t = t.replace(Regex("[\\s\\u00A0]+"), " ")
        return t
    }

    fun sha256(b: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(b)
    fun hmacKey(key: ByteArray) = SecretKeySpec(sha256(key + "hmac".toByteArray()), "HmacSHA256")
    fun ctrIv(key: ByteArray) = sha256(key + "ctr".toByteArray()).copyOf(16)
    fun mac(): Mac = Mac.getInstance("HmacSHA256")
}
