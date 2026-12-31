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
    private const val PSM_AUTO = 3          // PSM_AUTO
    private const val PSM_SINGLE_BLOCK = 6  // PSM_SINGLE_BLOCK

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
            else { base.pageSegMode = PSM_AUTO; api = base; base }
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr init exception $e")
            null
        }
    }

    private fun decode(bytes: ByteArray, maxSide: Int): Bitmap? {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        val w = opts.outWidth; val h = opts.outHeight
        if (w <= 0 || h <= 0) return null
        var sample = 1
        while (w / sample > maxSide || h / sample > maxSide) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size,
            BitmapFactory.Options().apply { inSampleSize = sample })
    }

    /** رمادي + شد التباين: يوضّح النص الرقيق والملوّن قبل القراءة. */
    private fun prep(src: Bitmap): Bitmap {
        val w = src.width; val h = src.height
        val px = IntArray(w * h); src.getPixels(px, 0, w, 0, 0, w, h)
        var mn = 255; var mx = 0
        val g = IntArray(px.size)
        for (i in px.indices) {
            val p = px[i]
            val l = (((p shr 16 and 0xFF) * 299 + (p shr 8 and 0xFF) * 587 + (p and 0xFF) * 114) / 1000)
            g[i] = l
            if (l < mn) mn = l
            if (l > mx) mx = l
        }
        val span = (mx - mn).coerceAtLeast(1)
        val out = IntArray(px.size)
        for (i in g.indices) {
            val v = ((g[i] - mn) * 255 / span).coerceIn(0, 255)
            out[i] = (0xFF shl 24) or (v shl 16) or (v shl 8) or v
        }
        val o = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        o.setPixels(out, 0, w, 0, 0, w, h)
        return o
    }

    private fun upscale(b: Bitmap, minSide: Int): Bitmap {
        val w = b.width; val h = b.height
        if (w >= minSide) return b
        val k = (minSide.toFloat() / w).coerceAtMost(2.5f)
        val nw = (w * k).toInt(); val nh = (h * k).toInt()
        val s = Bitmap.createScaledBitmap(b, nw, nh, true)
        return s
    }

    private fun run(bmp: Bitmap, psm: Int, c: Context): String {
        val base = engine(c) ?: return ""
        base.pageSegMode = psm
        base.setImage(bmp)
        return (base.utF8Text ?: "").trim()
    }

    /** الأرقام العربية الهندية ترجع أحيانًا معكوسة داخل الرقم الواحد (١٠ ← ٠١)، فنعكس كل مجموعة أرقام. */
    private fun fixDigits(s: String): String {
        val sb = StringBuilder()
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            val isDigit = ch in '\u0660'..'\u0669' || ch in '\u06F0'..'\u06F9'
            if (isDigit) {
                var j = i
                while (j < s.length && (s[j] in '\u0660'..'\u0669' || s[j] in '\u06F0'..'\u06F9')) j++
                sb.append(s.substring(i, j).reversed())
                i = j
            } else {
                sb.append(ch); i++
            }
        }
        return sb.toString()
    }

    /**
     * قياس فقط: قراءة بإعداد صفحات مختلف (وبتكبير اختياري) بدون تصحيح أرقام.
     * upscaleTo = 0 يعني بدون تكبير. تُستخدم في اختبار المحرك على الإيميوليتر.
     */
    fun textPsm(c: Context, bytes: ByteArray, psm: Int, upscaleTo: Int = 0, maxSide: Int = 1600): String {
        return try {
            val src = decode(bytes, maxSide) ?: return ""
            val bmp = if (upscaleTo > 0) upscale(src, upscaleTo) else src
            val out = run(bmp, psm, c)
            try { if (bmp !== src) bmp.recycle(); src.recycle() } catch (e: Exception) { }
            out
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr psm$psm failed $e"); ""
        }
    }

    /**
     * قراءة بعد إضافة هامش أبيض حول الصورة: Tesseract يسقط أحيانًا أول سطر ملتصق بحافة الصورة.
     */
    fun textPadded(c: Context, bytes: ByteArray, padPct: Int = 12, maxSide: Int = 1600): String {
        return try {
            val src = decode(bytes, maxSide) ?: return ""
            val pad = (src.height * padPct / 100).coerceAtLeast(10)
            val w = src.width + pad * 2
            val h = src.height + pad * 2
            val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val cv = android.graphics.Canvas(out)
            cv.drawColor(android.graphics.Color.WHITE)
            cv.drawBitmap(src, pad.toFloat(), pad.toFloat(), null)
            val txt = run(out, PSM_AUTO, c)
            try { out.recycle(); src.recycle() } catch (e: Exception) { }
            txt
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr pad failed $e"); ""
        }
    }

    /** قراءة الشريط العلوي وحده (سطر واحد): لالتقاط عنوان الصفحة اللي يسقطه التحليل العام. */
    fun textTopBand(c: Context, bytes: ByteArray, fracPct: Int = 30, maxSide: Int = 1600): String {
        return try {
            val src = decode(bytes, maxSide) ?: return ""
            val hh = (src.height * fracPct / 100).coerceAtLeast(20)
            val crop = Bitmap.createBitmap(src, 0, 0, src.width, hh)
            val txt = run(crop, 7, c)
            try { crop.recycle(); src.recycle() } catch (e: Exception) { }
            txt
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr topband failed $e"); ""
        }
    }

    /** القراءة القديمة كما هي (مرجع للمقارنة فقط). */
    fun textRaw(c: Context, bytes: ByteArray, maxSide: Int = 1600): String {
        return try {
            val bmp = decode(bytes, maxSide) ?: return ""
            val out = run(bmp, PSM_AUTO, c)
            try { bmp.recycle() } catch (e: Exception) { }
            out
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr raw failed $e"); ""
        }
    }

    /** قراءة بمعالجة مسبقة بدون تصحيح الأرقام (مرجع للمقارنة فقط). */
    fun textPre(c: Context, bytes: ByteArray, maxSide: Int = 2000): String {
        return try {
            val src = decode(bytes, maxSide) ?: return ""
            val up = upscale(src, 1200)
            val bmp = prep(up)
            val out = run(bmp, PSM_SINGLE_BLOCK, c)
            try { bmp.recycle(); if (up !== src) up.recycle(); src.recycle() } catch (e: Exception) { }
            out
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr pre failed $e"); ""
        }
    }

    /**
     * يرجّع النص المقروء، أو نص فاضي لو ما قدر.
     * المقاس على صورة الاختبار: PSM_AUTO على الصورة كما هي يعطي ٧٤ حرفًا (سطرين كاملين)،
     * والمعالجة المسبقة + PSM_SINGLE_BLOCK تعطي ٤١ حرفًا فقط وتفقد أول سطر — فاخترنا الأولى + تصحيح الأرقام.
     */
    fun text(c: Context, bytes: ByteArray, maxSide: Int = 1600): String {
        return try {
            val bmp = decode(bytes, maxSide) ?: return ""
            val out = run(bmp, PSM_AUTO, c)
            try { bmp.recycle() } catch (e: Exception) { }
            fixDigits(out)
        } catch (e: Throwable) {
            android.util.Log.i("MyMemory", "ocr failed $e")
            ""
        }
    }
}
