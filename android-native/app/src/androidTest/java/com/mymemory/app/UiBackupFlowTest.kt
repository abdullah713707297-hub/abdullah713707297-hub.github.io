package com.mymemory.app

import android.os.Environment
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Drives the real screens: open the app, tap النسخ الاحتياطي, tap the backup
 *  button, confirm the system save dialog, and look for the file it produced. */
@RunWith(AndroidJUnit4::class)
class UiBackupFlowTest {

    private val ctx get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun backupButtonProducesAFileFromTheUi() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        ctx.startActivity(ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)!!
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))

        // bottom bar tab
        device.waitForIdle()
        Thread.sleep(4000)
        val shown = device.wait(Until.hasObject(By.textContains("النسخ")), 20_000)
        if (!shown) {
            val bos = java.io.ByteArrayOutputStream()
            device.dumpWindowHierarchy(bos)
            val focus = device.executeShellCommand("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'")
            throw AssertionError("backup tab visible? no. focus=[$focus] hierarchy=" + bos.toString("UTF-8").take(20000))
        }
        val tab = device.findObject(By.textContains("النسخ"))
        if (tab == null) {
            val texts = device.findObjects(By.clazz("android.widget.TextView")).map { it.text }
            throw AssertionError("no backup tab; visible texts=$texts")
        }
        tab.click()
        assertTrue("backup screen button", device.wait(Until.hasObject(By.textContains("نسخ احتياطي")), 15_000))
        device.findObject(By.textContains("نسخ احتياطي")).click()

        // the in-app sheet asks for an optional password; confirm with the gold button
        assertTrue("backup sheet", device.wait(Until.hasObject(By.text("سوِّ النسخة")), 10_000))
        device.findObject(By.text("سوِّ النسخة")).click()

        // system "create document" dialog: accept the suggested name
        val saved = device.wait(Until.hasObject(By.text("SAVE")), 20_000) ||
            device.wait(Until.hasObject(By.text("Save")), 5_000) ||
            device.wait(Until.hasObject(By.text("حفظ")), 5_000)
        assertTrue("save dialog appeared", saved)
        val btn = device.findObject(By.text("SAVE")) ?: device.findObject(By.text("Save")) ?: device.findObject(By.text("حفظ"))
        btn.click()

        // the app records the file it produced; read that record instead of shelling out
        val record = java.io.File(ctx.filesDir, "last_backup.json")
        var json: org.json.JSONObject? = null
        for (i in 0 until 30) {
            if (record.exists() && record.length() > 0) {
                json = try { org.json.JSONObject(record.readText()) } catch (e: Exception) { null }
                if (json != null) break
            }
            Thread.sleep(1000)
        }
        assertTrue("the app never recorded a finished backup", json != null)
        val uri = json!!.getString("uri")
        var name = ""
        var size = json.optLong("size", -1)
        ctx.contentResolver.query(android.net.Uri.parse(uri), null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val ni = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                val si = c.getColumnIndex(android.provider.OpenableColumns.SIZE)
                if (ni >= 0) name = c.getString(ni) ?: ""
                if (si >= 0 && size <= 0) size = c.getLong(si)
            }
        }
        assertTrue("the saved document should be a .mmbackup (name=$name uri=$uri)", name.endsWith(".mmbackup"))
        assertTrue("the saved backup must not be empty (size=$size name=$name)", size > 0)
        // leave nothing behind for the restore test to pick by mistake
        File(Environment.getExternalStorageDirectory(), "Download").listFiles()
            ?.filter { it.name.endsWith(".mmbackup") }?.forEach { it.delete() }
    }
}
