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

/** End-to-end on a real Android runtime: writes real files under DCIM, backs
 *  them up, deletes them, restores, and checks they are back at their paths. */
@RunWith(AndroidJUnit4::class)
class BackupEngineTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun backupThenRestorePutsFilesBackInPlace() {
        val camDir = File(Environment.getExternalStorageDirectory(), "DCIM/Camera")
        camDir.mkdirs()
        val photo = File(camDir, "mm_test_photo.jpg")
        val bytes = ByteArray(300_000) { (it % 250).toByte() }
        photo.writeBytes(bytes)
        val doc = File(Environment.getExternalStorageDirectory(), "Documents/mm_test_doc.txt")
        doc.parentFile?.mkdirs()
        doc.writeText("مرحبا من ذاكرتي")

        val backup = File(ctx.cacheDir, "engine_test.mmbak")
        val engine = BackupEngine(ctx)
        val n = engine.writeBackup(FileOutputStream(backup), "pw1234", "مدينتك؟", "المدينة المنورة", "{}") { _, _, _ -> }
        assertTrue("backup should contain files", n >= 2)
        assertTrue("backup file written", backup.length() > 1000)

        // simulate a format: the phone's copies are gone
        photo.delete(); doc.delete()
        assertTrue(!photo.exists())

        val r = engine.restore(Uri.fromFile(backup), null, "المدينه المنوره", "overwrite") { _, _, _ -> }
        assertEquals(0, r.getInt("failed"))
        assertTrue("photo restored at its path", photo.exists())
        assertTrue("doc restored at its path", doc.exists())
        assertEquals(bytes.size.toLong(), photo.length())
        assertEquals("مرحبا من ذاكرتي", doc.readText())

        // wrong secret must be refused, and must not touch anything
        photo.delete()
        var refused = false
        try { engine.restore(Uri.fromFile(backup), "wrong", null, "overwrite") { _, _, _ -> } }
        catch (e: IllegalStateException) { refused = true }
        assertTrue("wrong password must throw", refused)
        assertTrue("nothing written on a refused restore", !photo.exists())
    }
}
