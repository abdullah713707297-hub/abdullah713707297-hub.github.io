package com.mymemory.app

import android.app.UiAutomation
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream

/** End-to-end on a real Android runtime, disposable files only:
 *  backup -> delete -> restore to original paths, restore from a COPY of the
 *  archive, conflict handling, and what happens without the permission. */
@RunWith(AndroidJUnit4::class)
class BackupEngineTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val base get() = Environment.getExternalStorageDirectory()

    private fun appops(mode: String) {
        val auto: UiAutomation = InstrumentationRegistry.getInstrumentation().uiAutomation
        val pfd: ParcelFileDescriptor = auto.executeShellCommand("appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE $mode")
        pfd.close()
        Thread.sleep(1200)
    }

    private fun seed(): Pair<File, File> {
        val camDir = File(base, "DCIM/Camera").apply { mkdirs() }
        val photo = File(camDir, "mm_test_photo.jpg")
        photo.writeBytes(ByteArray(300_000) { (it % 250).toByte() })
        val doc = File(base, "Documents/mm_test_doc.txt").apply { parentFile?.mkdirs() }
        doc.writeText("مرحبا من ذاكرتي")
        return photo to doc
    }

    @Test
    fun backupRestoreRoundTripOnRealPaths() {
        appops("allow")
        val (photo, doc) = seed()
        val backup = File(ctx.cacheDir, "engine_test.mmbak")
        val engine = BackupEngine(ctx)
        val n = engine.writeBackup(FileOutputStream(backup), "pw1234", "مدينتك؟", "المدينة المنورة", "{}") { _, _, _ -> }
        assertTrue("backup should include the seeded files", n >= 2)
        assertTrue(backup.length() > 1000)

        // restore from a COPY, the way he would move the file to another phone
        val copy = File(ctx.cacheDir, "moved_to_other_phone.mmbak")
        backup.copyTo(copy, overwrite = true)
        backup.delete()

        photo.delete(); doc.delete()
        val r = engine.restore(Uri.fromFile(copy), null, "المدينه المنوره", "overwrite") { _, _, _ -> }
        assertEquals(0, r.getInt("failed"))
        assertTrue("photo back at its path", photo.exists())
        assertTrue("doc back at its path", doc.exists())
        assertEquals("مرحبا من ذاكرتي", doc.readText())

        // wrong secret is refused and writes nothing
        photo.delete()
        var refused = false
        try { engine.restore(Uri.fromFile(copy), "wrong", null, "overwrite") { _, _, _ -> } }
        catch (e: IllegalStateException) { refused = true }
        assertTrue("wrong password must throw", refused)
        assertTrue("nothing written on a refused restore", !photo.exists())

        photo.delete(); doc.delete(); copy.delete()
    }

    @Test
    fun existingFileConflictPolicies() {
        appops("allow")
        val (photo, _) = seed()
        val backup = File(ctx.cacheDir, "conflict.mmbak")
        val engine = BackupEngine(ctx)
        engine.writeBackup(FileOutputStream(backup), "pw", null, null, "{}") { _, _, _ -> }

        // skip: the existing file must stay exactly as it is
        photo.writeText("نسخة قديمة موجودة")
        var r = engine.restore(Uri.fromFile(backup), "pw", null, "skip") { _, _, _ -> }
        assertTrue("skip must leave the existing file alone", photo.readText() == "نسخة قديمة موجودة")
        assertTrue("skip counted", r.getInt("skipped") >= 1)

        // keepboth: both files survive
        r = engine.restore(Uri.fromFile(backup), "pw", null, "keepboth") { _, _, _ -> }
        val siblings = photo.parentFile!!.listFiles()!!.filter { it.name.startsWith("mm_test_photo") }
        assertTrue("keepboth leaves two files", siblings.size >= 2)

        // overwrite: original content comes back
        r = engine.restore(Uri.fromFile(backup), "pw", null, "overwrite") { _, _, _ -> }
        assertEquals(300_000L, photo.length())

        siblings.forEach { it.delete() }
        backup.delete()
    }

    @Test
    fun withoutPermissionItReportsNoFilesInsteadOfClaimingSuccess() {
        appops("deny")
        val backup = File(ctx.cacheDir, "noperm.mmbak")
        val engine = BackupEngine(ctx)
        val collected = try { engine.collect().size } catch (e: Exception) { -1 }
        assertTrue("without the permission nothing is collected (got $collected)", collected == 0)
        val n = try { engine.writeBackup(FileOutputStream(backup), null, null, null, "{}") { _, _, _ -> } } catch (e: Exception) { -1 }
        assertTrue("backup must not claim files it could not read (got $n)", n == 0)
        appops("allow")
        assertTrue("permission restored", try { engine.collect().size } catch (e: Exception) { -1 } >= 0)
    }
}
