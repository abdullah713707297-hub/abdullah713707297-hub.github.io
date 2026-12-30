package com.mymemory.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import java.io.File

/** اختبار فقط (بناء debug): يستعيد ملف نسخة من مسار مباشر ويطبع النتيجة في السجل. */
class RestoreTestReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val pending = goAsync()
        Thread {
            val path = intent.getStringExtra("path") ?: ""
            if (intent.action == "com.mymemory.app.OCRTEST") {
                try {
                    val f = File(path)
                    if (!f.exists()) { android.util.Log.i("MyMemory", "OCR_TEST missing $path"); return@Thread }
                    val t0 = System.currentTimeMillis()
                    val txt = Ocr.text(c, f.readBytes())
                    val ms = System.currentTimeMillis() - t0
                    android.util.Log.i("MyMemory", "OCR_TEST chars=${txt.length} ms=$ms text=" + txt.replace("\n", " | "))
                } catch (e: Exception) {
                    android.util.Log.i("MyMemory", "OCR_TEST failed $e")
                } finally { pending.finish() }
                return@Thread
            }
            try {
                val f = File(path)
                if (!f.exists()) {
                    android.util.Log.i("MyMemory", "RESTORE_TEST missing $path")
                    return@Thread
                }
                val email = intent.getStringExtra("email") ?: ""
                val res = BackupEngine(c).restore(Uri.fromFile(f), null, null, "keepboth", email) { _, _, _ -> }
                if (res.optBoolean("account_mismatch")) {
                    android.util.Log.i("MyMemory", "RESTORE_TEST mismatch email=$email masked=${res.optString("backup_email_masked")} written=${res.optInt("written")}")
                    return@Thread
                }
                val app = res.optJSONObject("app_data")
                val items = app?.optJSONArray("items")?.length() ?: -1
                android.util.Log.i("MyMemory", "RESTORE_TEST ok file=${f.name} size=${f.length()} files=${res.optInt("files")} written=${res.optInt("written")} skipped=${res.optInt("skipped")} failed=${res.optInt("failed")} app_items=$items")
            } catch (e: Exception) {
                android.util.Log.i("MyMemory", "RESTORE_TEST failed $e")
            } finally {
                pending.finish()
            }
        }.start()
    }
}
