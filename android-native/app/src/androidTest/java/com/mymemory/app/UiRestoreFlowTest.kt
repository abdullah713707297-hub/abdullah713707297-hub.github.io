package com.mymemory.app

import android.content.Intent
import android.net.Uri
import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream

/** Proves everything after the file is chosen: the app is handed the archive URI
 *  the same way the picker result would, the restore sheet appears, and the
 *  restore runs from the screens. Only Android's own picker tap is left out. */
@RunWith(AndroidJUnit4::class)
class UiRestoreFlowTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val device by lazy { UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()) }

    @Test
    fun restoreFromTheScreensPutsADeletedFileBack() {
        fun scrub(dir: File, depth: Int) {
            if (depth > 4) return
            dir.listFiles()?.forEach { f ->
                if (f.isDirectory && f.name != "Android") scrub(f, depth + 1)
                else if (f.isFile && (f.name.endsWith(".mmbackup") || f.name.startsWith("mm_test_") || f.name.startsWith("mm_ui_"))) f.delete()
            }
        }
        scrub(Environment.getExternalStorageDirectory(), 0)

        val camDir = File(Environment.getExternalStorageDirectory(), "DCIM/Camera").apply { mkdirs() }
        val photo = File(camDir, "mm_ui_restore.txt")
        val content = "ملف اختبار الاستعادة من الواجهة"
        photo.writeText(content)

        // a real archive, made by the same engine the app uses
        val archive = File(ctx.cacheDir, "ui_restore.mmbak")
        BackupEngine(ctx).writeBackup(FileOutputStream(archive), "pw1234", null, null, "{}") { _, _, _ -> }
        assertTrue("archive made", archive.length() > 200)
        photo.delete()
        assertTrue("original deleted before restore", !photo.exists())
        File(ctx.filesDir, "last_restore.json").delete()
        File(ctx.filesDir, "last_error.json").delete()

        // hand the app the URI exactly as the picker result would
        ctx.startActivity(Intent(ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("restore_uri", Uri.fromFile(archive).toString()))

        val sheet = device.wait(Until.hasObject(By.textContains("ابدأ الاستعادة")), 40_000)
        if (!sheet) {
            val err = File(ctx.filesDir, "last_error.json")
            throw AssertionError("restore sheet did not appear; app said=" + (if (err.exists()) err.readText() else "nothing"))
        }
        device.findObject(By.textContains("ابدأ الاستعادة")).click()

        var restored = false
        for (i in 0 until 60) { if (photo.exists() && photo.readText() == content) { restored = true; break }; Thread.sleep(1000) }
        if (!restored) {
            val rec = File(ctx.filesDir, "last_restore.json")
            val err = File(ctx.filesDir, "last_error.json")
            throw AssertionError("file not back. restore=" + (if (rec.exists()) rec.readText() else "none") +
                " error=" + (if (err.exists()) err.readText() else "none") + " exists=" + photo.exists())
        }
        assertEquals(content, photo.readText())
        photo.delete()
    }
}
