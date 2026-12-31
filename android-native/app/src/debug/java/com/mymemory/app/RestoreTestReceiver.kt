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
            if (intent.action == "com.mymemory.app.SHOW") {
                try {
                    val screen = intent.getStringExtra("screen") ?: ""
                    val b64 = intent.getStringExtra("jsb64") ?: ""
                    val js = if (b64.isNotEmpty())
                        String(android.util.Base64.decode(b64, android.util.Base64.DEFAULT), Charsets.UTF_8)
                    else if (screen.isNotEmpty()) "show('" + screen + "')"
                    else (intent.getStringExtra("js") ?: "")
                    android.util.Log.i("MyMemory", "SHOW js=$js")
                    MainActivity.instance?.evalJs(js)
                } catch (e: Exception) {
                    android.util.Log.i("MyMemory", "SHOW failed $e")
                } finally { pending.finish() }
                return@Thread
            }
            if (intent.action == "com.mymemory.app.OCRTEST") {
                try {
                    val f = File(path)
                    if (!f.exists()) { android.util.Log.i("MyMemory", "OCR_TEST missing $path"); return@Thread }
                    val bytes = f.readBytes()
                    val t0 = System.currentTimeMillis()
                    val raw = Ocr.textRaw(c, bytes)
                    val t1 = System.currentTimeMillis()
                    val pre = Ocr.textPre(c, bytes)
                    val t2 = System.currentTimeMillis()
                    val full = Ocr.text(c, bytes)
                    val t3 = System.currentTimeMillis()
                    android.util.Log.i("MyMemory", "OCR_RAW chars=${raw.length} ms=${t1 - t0} text=" + raw.replace("\n", " | "))
                    android.util.Log.i("MyMemory", "OCR_PRE chars=${pre.length} ms=${t2 - t1} text=" + pre.replace("\n", " | "))
                    val p4 = Ocr.textPsm(c, bytes, 4)
                    val p11 = Ocr.textPsm(c, bytes, 11)
                    val up2 = Ocr.textPsm(c, bytes, 3, 1200)
                    android.util.Log.i("MyMemory", "OCR_P4 chars=${p4.length} text=" + p4.replace("\n", " | "))
                    android.util.Log.i("MyMemory", "OCR_P11 chars=${p11.length} text=" + p11.replace("\n", " | "))
                    android.util.Log.i("MyMemory", "OCR_UP2 chars=${up2.length} text=" + up2.replace("\n", " | "))
                    val pad = Ocr.textPadded(c, bytes)
                    android.util.Log.i("MyMemory", "OCR_PAD chars=${pad.length} text=" + pad.replace("\n", " | "))
                    val top = Ocr.textTopBand(c, bytes)
                    android.util.Log.i("MyMemory", "OCR_TOP chars=${top.length} text=" + top.replace("\n", " | "))
                    android.util.Log.i("MyMemory", "OCR_TEST chars=${full.length} ms=${t3 - t2} text=" + full.replace("\n", " | "))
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
