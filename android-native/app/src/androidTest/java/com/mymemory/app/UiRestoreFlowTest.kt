package com.mymemory.app

import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Whole promise from the screens: back up, delete the original, restore from
 *  the file through the app, and find the original back at its path. */
@RunWith(AndroidJUnit4::class)
class UiRestoreFlowTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val device by lazy { UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()) }

    private fun tap(text: String, wait: Long = 20_000): Boolean {
        if (!device.wait(Until.hasObject(By.textContains(text)), wait)) return false
        device.findObject(By.textContains(text)).click()
        return true
    }

    private fun launchApp() {
        ctx.startActivity(ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)!!
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
        device.wait(Until.hasObject(By.textContains("النسخ")), 30_000)
        Thread.sleep(3000)
    }

    @Test
    fun restoreFromTheUiPutsADeletedFileBack() {
        // start clean: no stale archives in Downloads that the picker could offer
        File(Environment.getExternalStorageDirectory(), "Download").listFiles()
            ?.filter { it.name.endsWith(".mmbackup") }?.forEach { it.delete() }
        File(ctx.filesDir, "last_restore.json").delete()
        val camDir = File(Environment.getExternalStorageDirectory(), "DCIM/Camera").apply { mkdirs() }
        val photo = File(camDir, "mm_ui_restore.txt")
        val content = "ملف اختبار الاستعادة من الواجهة"
        photo.writeText(content)

        launchApp()

        // backup through the screens (no password, so restore needs none)
        assertTrue("backup tab", tap("النسخ", 30_000))
        assertTrue("backup button", tap("نسخ احتياطي", 15_000))
        assertTrue("sheet", tap("سوِّ النسخة", 15_000))
        val saved = device.wait(Until.hasObject(By.text("SAVE")), 20_000) ||
            device.wait(Until.hasObject(By.text("Save")), 5_000) ||
            device.wait(Until.hasObject(By.text("حفظ")), 5_000)
        assertTrue("save dialog", saved)
        (device.findObject(By.text("SAVE")) ?: device.findObject(By.text("Save")) ?: device.findObject(By.text("حفظ"))).click()

        val record = File(ctx.filesDir, "last_backup.json")
        var ok = false
        for (i in 0 until 40) { if (record.exists() && record.length() > 0) { ok = true; break }; Thread.sleep(1000) }
        assertTrue("a backup was recorded before restore", ok)
        val recJson = org.json.JSONObject(record.readText())
        var savedName = ""
        ctx.contentResolver.query(android.net.Uri.parse(recJson.getString("uri")), null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val ni = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (ni >= 0) savedName = c.getString(ni) ?: ""
            }
        }
        assertTrue("could not read the saved name", savedName.isNotEmpty())

        // the format: the phone copy is gone
        photo.delete()
        assertTrue("original deleted before restore", !photo.exists())

        // restore through the screens
        assertTrue("restore button", tap("استعادة من ملف", 15_000))

        // system file picker: find the archive (Recent, else Downloads)
        var picked = device.wait(Until.hasObject(By.text(savedName)), 15_000)
        if (!picked) {
            device.findObject(By.desc("Show roots"))?.click()
            device.wait(Until.hasObject(By.textContains("Downloads")), 8_000)
            device.findObject(By.textContains("Downloads"))?.click()
            picked = device.wait(Until.hasObject(By.text(savedName)), 12_000)
        }
        if (!picked) {
            val bos = java.io.ByteArrayOutputStream(); device.dumpWindowHierarchy(bos)
            throw AssertionError("archive not visible in the picker: " + bos.toString("UTF-8").take(2500))
        }
        device.findObject(By.text(savedName)).click()

        // restore sheet -> go
        val sheetUp = device.wait(Until.hasObject(By.textContains("ابدأ الاستعادة")), 25_000)
        if (!sheetUp) {
            val bos = java.io.ByteArrayOutputStream(); device.dumpWindowHierarchy(bos)
            throw AssertionError("restore sheet did not appear after picking the file: " + bos.toString("UTF-8").take(2500))
        }
        device.findObject(By.textContains("ابدأ الاستعادة")).click()

        var restored = false
        for (i in 0 until 60) { if (photo.exists() && photo.readText() == content) { restored = true; break }; Thread.sleep(1000) }
        if (!restored) {
            val rec = File(ctx.filesDir, "last_restore.json")
            throw AssertionError("file not back. app restore record=" +
                (if (rec.exists()) rec.readText() else "none") + " photoExists=" + photo.exists())
        }
        assertEquals(content, photo.readText())
        photo.delete()
    }
}
