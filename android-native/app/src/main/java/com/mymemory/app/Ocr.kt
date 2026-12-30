package com.mymemory.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.googlecode.tesseract.android.TessBaseAPI
import java.io.File
import java.io.FileOutputStream

/**
 * قراءة النص العربي من الصور — على الجهاز فقط، بدون إنترنت وبدون أي تكلفة.
 * ملف اللغة ara.traineddata مضمّن في assets/tessdata وينسخ مرة واحدة لمجلد التطبيق.
 */
object Ocr {
    private var api: TessBaseAPI? = null

    private fun dataDir(c: Context): File {
        val dir = File(c.filesDir, "tessdata")
        if (!dir.exists()) dir.mkdirs()
        val f = File(dir, "ara.traineddata")
        if (!f.exists() || f.length() < 1000) {
            try {
                c.assets.open("tessdata/ara.traineddata").use { input ->
                    FileOutputStream(f).use { out -> input.copyTo(out) }
                }
            } catch (e: Exception) {
                android.util.Log.i("MyMemory", "ocr traineddata copy failed $e")
            }
        }
        return c.filesDir
    }

    @Synchronized
    private fun engine(c: Context): TessBaseAPI? {
        api?.let { return it }
        return try {
            val base = TessBaseAPI()
            val ok = base.init(dataDir(c).absolutePath, "ara")
            if (!ok) { android.util.Log.i("MyMemory", "ocr init failed"); null }
            else { base.pageSegMode = TessBaseAPI.PageSegMode.PSM_AUTO; api = base; base }
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr init exception $e")
            null
        }
    }

    /** يرجّع النص المقروء، أو نص فاضي لو ما قدر. */
    fun text(c: Context, bytes: ByteArray, maxSide: Int = 1600): String {
        return try {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
            val w = opts.outWidth; val h = opts.outHeight
            if (w <= 0 || h <= 0) return ""
            var sample = 1
            while (w / sample > maxSide || h / sample > maxSide) sample *= 2
            val bmp: Bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size,
                BitmapFactory.Options().apply { inSampleSize = sample }) ?: return ""
            val base = engine(c) ?: return ""
            base.setImage(bmp)
            val out = base.utF8Text ?: ""
            try { bmp.recycle() } catch (e: Exception) { }
            out.trim()
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr failed $e")
            ""
        }
    }
}
