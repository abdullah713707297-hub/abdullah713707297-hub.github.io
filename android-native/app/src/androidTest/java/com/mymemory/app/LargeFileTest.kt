package com.mymemory.app

import android.net.Uri
import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

/** One large file through the streaming path: nothing is held in memory. */
@RunWith(AndroidJUnit4::class)
class LargeFileTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext

    private fun hash(f: File, chunks: List<Int>): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(1 shl 20)
        f.inputStream().use { input ->
            var pos = 0
            while (true) {
                val n = input.read(buf); if (n < 0) break
                if (chunks.any { it >= pos && it < pos + n }) md.update(buf, 0, n)
                pos += n
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    @Test
    fun gigabyteFileSurvivesBackupAndRestore() {
        val dir = File(Environment.getExternalStorageDirectory(), "DCIM/Large").apply { mkdirs() }
        val big = File(dir, "mm_big.bin")
        val chunk = ByteArray(8 shl 20) { (it % 251).toByte() }
        FileOutputStream(big).use { out -> repeat(150) { out.write(chunk) } }   // ~1.2 GB
        assertTrue("test file created", big.length() > 1_000_000_000L)
        val before = hash(big, listOf(0, 500_000_000, 1_000_000_000))

        val archive = File(ctx.cacheDir, "large.mmbak")
        val engine = BackupEngine(ctx)
        engine.writeBackup(FileOutputStream(archive), "pw", null, null, "{}") { _, _, _ -> }
        assertTrue("archive written", archive.length() > 1_000_000_000L)

        big.delete()
        val r = engine.restore(Uri.fromFile(archive), "pw", null, "overwrite") { _, _, _ -> }
        assertEquals(0, r.getInt("failed"))
        assertTrue("large file restored", big.exists())
        assertEquals(1_258_291_200L, big.length())
        assertEquals("content identical at sampled offsets", before, hash(big, listOf(0, 500_000_000, 1_000_000_000)))

        big.delete(); archive.delete()
    }
}
