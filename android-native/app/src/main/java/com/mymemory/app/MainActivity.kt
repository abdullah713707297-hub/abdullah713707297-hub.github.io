package com.mymemory.app

import android.content.Intent
import android.provider.MediaStore
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    companion object {
        /** مرجع ثابت للاختبار الآلي فقط (بناء debug يستخدمه). لا يؤثر على التطبيق المنشور. */
        @JvmStatic
        var instance: MainActivity? = null
    }

    /** تنفيذ JS داخل الـWebView — يُستخدم من مستقبل الاختبار فقط. */
    fun evalJs(js: String) {
        runOnUiThread { try { web.evaluateJavascript(js, null) } catch (e: Throwable) { } }
    }

    private lateinit var web: WebView
    private val engine by lazy { BackupEngine(this) }
    private val io = Executors.newSingleThreadExecutor()
    private var pendingBackup: JSONObject? = null
    private var pendingOpen: String? = null
    private var pendingShare: JSONObject? = null
    private var pageReady = false
    private var voiceRecorder: android.media.MediaRecorder? = null
    private var voiceFile: File? = null
    private var photoUri: Uri? = null
    private var bridgeRefHolder: Bridge? = null
    private var filePathCallback: android.webkit.ValueCallback<Array<Uri>>? = null
    private val notifPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) js("MM.onCapture('voice','', '', 0)")
    }
    /** بعض تطبيقات الكاميرا (سامسونج وغيرها) ما تكتب الملف إلا إذا مُنحت صلاحية الكتابة على الـ URI صراحة. */
    private class TakePhotoGranted : ActivityResultContracts.TakePicture() {
        override fun createIntent(context: android.content.Context, input: Uri): Intent =
            super.createIntent(context, input).apply {
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
    }

    private val takePhoto = registerForActivityResult(TakePhotoGranted()) { ok ->
        val u = photoUri
        if (!ok || u == null) { js("MM.onCapture('photo','', '', 0)"); return@registerForActivityResult }
        io.execute {
            try {
                val name = "IMG_" + System.currentTimeMillis() + ".jpg"
                val dest = File(filesDir, "app/" + name)
                dest.parentFile?.mkdirs()
                contentResolver.openInputStream(u)?.use { i -> dest.outputStream().use { o -> i.copyTo(o) } }
                android.util.Log.i("MyMemory", "photo captured ${dest.length()}")
                if (dest.length() < 1024L) {   /* ملف فاضي = الكاميرا ما كتبت شي */
                    try { dest.delete() } catch (e: Exception) { }
                    js("MM.onCapture('photo','', '', 0)"); return@execute
                }
                js("MM.onCapture('photo', ${JSONObject.quote(name)}, ${JSONObject.quote("صورة " + name)}, ${dest.length()})")
            } catch (e: Exception) { writeErr("photo", e); js("MM.onCapture('photo','', '', 0)") }
        }
    }

    /** نتيجة منتقي الملفات لصفحات الويب (<input type=file>) — بدونه الضغط على «اختر صورة» ما يفتح شي */
    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult
        if (res.resultCode != android.app.Activity.RESULT_OK) { cb.onReceiveValue(null); return@registerForActivityResult }
        val data = res.data
        val uris: Array<Uri>? = try {
            when {
                data?.clipData != null -> {
                    val cd = data.clipData!!
                    Array(cd.itemCount) { cd.getItemAt(it).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
        } catch (e: Exception) { null }
        cb.onReceiveValue(uris)
    }

    private val createDoc = registerForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
        val req = pendingBackup
        pendingBackup = null
        if (uri == null || req == null) { js("MM.onCancel()"); return@registerForActivityResult }
        io.execute {
            try {
                val out = contentResolver.openOutputStream(uri)
                if (out == null) throw IllegalStateException("ما قدرنا نكتب الملف")
                val n = engine.writeBackup(out, req.optString("password").ifEmpty { null },
                    req.optString("question").ifEmpty { null }, req.optString("answer").ifEmpty { null },
                    req.optString("app_data", "{}"), req.optString("roots", ""),
                    req.optString("account_email", "")) { done, total, path -> js("MM.onProgress($done,$total,${JSONObject.quote(path)})") }
                var dispName = ""
                try {
                    contentResolver.query(uri, null, null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val ni = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                            if (ni >= 0) dispName = c.getString(ni) ?: ""
                        }
                    }
                } catch (e: Exception) { }
                val stamp = JSONObject().put("uri", uri.toString()).put("files", n).put("name", dispName)
                    .put("at", System.currentTimeMillis()).put("size", try { contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L } catch (e: Exception) { -1L })
                File(filesDir, "last_backup.json").writeText(stamp.toString())
                android.util.Log.i("MyMemory", "backup done: $stamp")
                js("MM.onBackupDone($n,${JSONObject.quote(uri.toString())})")
            } catch (e: Exception) {
                writeErr("backup", e)
                js("MM.onError(${JSONObject.quote(e.message ?: "فشل النسخ")})")
            }
        }
    }

    private val openDoc = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) { js("MM.onCancel()"); return@registerForActivityResult }
        handlePickedFile(uri)
    }

    /** Everything that happens after a file is chosen: read the header, tell the
     *  screens, and let them run the restore. */
    private fun handlePickedFile(uri: Uri) {
        io.execute {
            try {
                val tmp = File(cacheDir, "inspect.mmbak")
                contentResolver.openInputStream(uri).use { input ->
                    if (input == null) throw IllegalStateException("ما قدرنا نقرأ الملف")
                    tmp.outputStream().use { o -> input.copyTo(o, Archive.CHUNK) }
                }
                val reader = ArchiveReader(tmp)
                val header = reader.readHeader()
                val q = engine.question(header)
                val hasPass = (header.optJSONArray("wraps") ?: org.json.JSONArray()).let { w ->
                    (0 until w.length()).any { w.getJSONObject(it).optString("type") == "password" }
                }
                val info = JSONObject().put("question", q ?: JSONObject.NULL).put("has_password", hasPass)
                    .put("files", header.optJSONArray("files")?.length() ?: 0)
                    .put("bytes", header.optLong("total_bytes", 0L))
                    .put("created_at", header.optLong("created_at", 0L))
                js("MM.onFileInfo(${JSONObject.quote(info.toString())},${JSONObject.quote(uri.toString())})")
            } catch (e: Exception) {
                writeErr("restore", e)
                js("MM.onError(${JSONObject.quote(e.message ?: "الملف غير صالح")})")
            }
        }
    }

    private fun prefs() = getSharedPreferences("mm", MODE_PRIVATE)
    private fun biometricAvailable(): Boolean {
        val bm = androidx.biometric.BiometricManager.from(this)
        return bm.canAuthenticate(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK) ==
            androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS
    }

    /** Fingerprint / face gate. Called at launch and when coming back after a while. */
    private fun promptBiometric(onFail: () -> Unit = {}) {
        if (!biometricAvailable()) { onFail(); return }
        val executor = androidx.core.content.ContextCompat.getMainExecutor(this)
        val prompt = androidx.biometric.BiometricPrompt(this, executor,
            object : androidx.biometric.BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: androidx.biometric.BiometricPrompt.AuthenticationResult) {
                    android.util.Log.i("MyMemory", "biometric ok")
                }
                override fun onAuthenticationError(code: Int, msg: CharSequence) { onFail() }
                override fun onAuthenticationFailed() { }
            })
        prompt.authenticate(androidx.biometric.BiometricPrompt.PromptInfo.Builder()
            .setTitle("ذاكرتي")
            .setSubtitle("افتح بالبصمة")
            .setNegativeButtonText("إلغاء")
            .setAllowedAuthenticators(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK)
            .build())
    }

    override fun onResume() {
        super.onResume()
        try { web.postDelayed({ try { bridgeRefHolder?.checkPendingUpdate() } catch (e: Exception) { } }, 1500) } catch (e: Exception) { }
        val enabled = prefs().getBoolean("bio_lock", false)
        if (enabled && System.currentTimeMillis() - prefs().getLong("paused_at", 0) > 60_000) promptBiometric()
    }

    override fun onPause() {
        super.onPause()
        prefs().edit().putLong("paused_at", System.currentTimeMillis()).apply()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        instance = this
        web = WebView(this)
        setContentView(web)
        WebView.setWebContentsDebuggingEnabled(true)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = true
        // everything is bundled in the APK: never serve a stale copy of the shell
        web.settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
        web.settings.mediaPlaybackRequiresUserGesture = false
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: android.webkit.WebResourceRequest) =
                loader.shouldInterceptRequest(request.url)
            override fun onPageFinished(view: WebView, url: String) {
                val p = pendingOpen
                if (p != null) { pendingOpen = null; view.postDelayed({ handlePickedFile(Uri.parse(p)) }, 1500) }
                pageReady = true
                val sh = pendingShare
                if (sh != null) {
                    pendingShare = null
                    view.postDelayed({ js("MM.onShare(" + JSONObject.quote(sh.toString()) + ")") }, 2000)
                }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: android.webkit.ConsoleMessage?): Boolean {
                if (m != null) android.util.Log.i("MyMemoryJS", m.message() + " @" + m.lineNumber())
                return true
            }
            override fun onShowFileChooser(
                view: WebView?,
                callback: android.webkit.ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val accept = (params?.acceptTypes ?: emptyArray()).filter { it.contains("/") }
                /* اختيار عدة ملفات مرة وحدة: الحقل multiple في الصفحة يجعل الوضع MODE_OPEN_MULTIPLE */
                val multi = params?.mode == android.webkit.WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
                android.util.Log.i("MyMemory", "CHOOSER mode=" + (params?.mode ?: -1) + " multi=" + multi + " accept=" + accept.joinToString(","))
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = accept.firstOrNull() ?: "*/*"
                    if (accept.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, accept.toTypedArray())
                    if (multi) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                val chooser = Intent.createChooser(intent, "اختر من الجهاز")
                // كاميرا إضافية لمّا يكون المطلوب صور
                if (accept.isEmpty() || accept.any { it.startsWith("image/") }) {
                    try {
                        val f = File(cacheDir, "cap_" + System.currentTimeMillis() + ".jpg")
                        val u = androidx.core.content.FileProvider.getUriForFile(this@MainActivity, packageName + ".fileprovider", f)
                        val cam = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).apply {
                            putExtra(android.provider.MediaStore.EXTRA_OUTPUT, u)
                            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cam))
                    } catch (e: Exception) { }
                }
                return try { pickFile.launch(chooser); true } catch (e: Exception) {
                    filePathCallback = null
                    false
                }
            }
            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: android.webkit.JsResult?): Boolean {
                androidx.appcompat.app.AlertDialog.Builder(this@MainActivity)
                    .setMessage(message).setPositiveButton("حسناً") { _, _ -> result?.confirm() }
                    .setOnCancelListener { result?.cancel() }.show()
                return true
            }
            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: android.webkit.JsResult?): Boolean {
                androidx.appcompat.app.AlertDialog.Builder(this@MainActivity)
                    .setMessage(message)
                    .setPositiveButton("نعم") { _, _ -> result?.confirm() }
                    .setNegativeButton("إلغاء") { _, _ -> result?.cancel() }
                    .setOnCancelListener { result?.cancel() }.show()
                return true
            }
        }
        val bridgeRef = Bridge()
        bridgeRefHolder = bridgeRef
        web.addJavascriptInterface(bridgeRef, "MMNative")
        /* التحديث: نستمع لانتهاء التنزيل، ونفحص لو كان نازل والتطبيق مسكّر */
        try { bridgeRef.registerUpdateReceiver() } catch (e: Exception) { }
        web.postDelayed({ try { bridgeRef.checkPendingUpdate() } catch (e: Exception) { } }, 3000)
        // debug builds only: let the test harness exercise the PDF maker without a camera
        maybeTestPdf(intent, bridgeRef, 5000)
        try { AutoBackup.scheduleNext(this) } catch (e: Exception) { }
        pendingOpen = intent?.getStringExtra("restore_uri")
        readShareIntent(intent)
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (androidx.core.content.ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    notifPerm.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                }
            } catch (e: Exception) { }
        }
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript(code, null) }

    /** Debug builds only: let the emulator harness drive the PDF maker without a camera. */
    private fun maybeTestPdf(i: Intent?, b: Bridge, delay: Long) {
        val dbg = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (!dbg) return
        val t = i?.getStringExtra("mmtest_pdf")
        if (t.isNullOrEmpty()) return
        val arr = org.json.JSONArray()
        t.split(",").forEach { arr.put(it) }
        web.postDelayed({ b.makePdf(arr.toString(), "مستند تجريبي.pdf") }, delay)
    }

    /** The phone's back button: close a sheet or go home first, and only then leave the app. */
    override fun onBackPressed() {
        if (pageReady) {
            web.evaluateJavascript("(function(){try{return (window.MM && MM.onBack) ? MM.onBack() : 'exit'}catch(e){return 'exit'}})()") { r ->
                if (r != null && r.contains("exit")) finish()
            }
        } else super.onBackPressed()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        maybeTestPdf(intent, Bridge(), 1500)
        readShareIntent(intent)
        if (!pageReady) return   // the page will pick it up with takePendingShare()
        val sh = pendingShare ?: return
        pendingShare = null      // delivered once: never re-import the same share on the next launch
        js("MM.onShare(" + JSONObject.quote(sh.toString()) + ")")
    }

    /** «مشاركة إلى ذاكرتي»: text, a link, or a file from another app. */
    private fun readShareIntent(i: Intent?) {
        if (i == null || i.action != Intent.ACTION_SEND) return
        val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: ""
        val subj = i.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
        val stream: Uri? = try {
            if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else @Suppress("DEPRECATION") i.getParcelableExtra(Intent.EXTRA_STREAM)
        } catch (e: Exception) { null }
        if (stream == null) {
            if (text.isBlank()) return
            pendingShare = JSONObject().put("kind", if (text.trim().startsWith("http")) "link" else "text")
                .put("text", text).put("title", subj)
            android.util.Log.i("MyMemory", "share in (text): " + text.take(60))
            i.action = null
            i.removeExtra(Intent.EXTRA_TEXT)
            return
        }
        io.execute {
            try {
                val mime = contentResolver.getType(stream) ?: "application/octet-stream"
                var name = "shared_" + System.currentTimeMillis()
                try {
                    contentResolver.query(stream, null, null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val ni = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                            if (ni >= 0) name = c.getString(ni) ?: name
                        }
                    }
                } catch (e: Exception) { }
                val safe = name.replace(Regex("[^\\w.\\-\\u0600-\\u06FF]+"), "_").takeLast(60)
                val dest = File(filesDir, "app/share_" + System.currentTimeMillis() + "_" + safe)
                dest.parentFile?.mkdirs()
                contentResolver.openInputStream(stream)?.use { inp -> dest.outputStream().use { o -> inp.copyTo(o) } }
                val obj = JSONObject().put("kind", "file").put("key", dest.name).put("name", name)
                    .put("mime", mime).put("size", dest.length()).put("text", text)
                android.util.Log.i("MyMemory", "share in: " + obj)
                i.action = null
                i.removeExtra(Intent.EXTRA_STREAM)
                if (pageReady) js("MM.onShare(" + JSONObject.quote(obj.toString()) + ")")
                else pendingShare = obj
            } catch (e: Exception) { writeErr("share-in", e) }
        }
    }

    /** «عبدالله مصلح» plus a timestamp, so two backups never collide in Downloads. */
    private fun backupFileName(): String {
        val f = java.text.SimpleDateFormat("yyyy-MM-dd HH-mm", java.util.Locale.US)
        return "عبدالله مصلح " + f.format(java.util.Date()) + ".mmbackup"
    }

    private fun writeErr(stage: String, e: Throwable) {
        try {
            File(filesDir, "last_error.json").writeText(JSONObject()
                .put("stage", stage).put("message", e.message ?: e.toString())
                .put("at", System.currentTimeMillis()).toString())
            android.util.Log.e("MyMemory", "$stage failed: ${e.message}", e)
        } catch (ignored: Exception) { }
    }

    private fun needAllFiles() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
            try {
                startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:$packageName")))
            } catch (e: Exception) {
                startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            }
        }
    }

    inner class Bridge {
        @JavascriptInterface fun hasAllFiles(): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.R || Environment.isExternalStorageManager()

        @JavascriptInterface fun requestAllFiles() = needAllFiles()

        @JavascriptInterface fun startBackup(json: String) {
            pendingBackup = JSONObject(json)
            runOnUiThread { createDoc.launch(backupFileName()) }
        }

        /** النسخة المشفّرة على المجلدات الثمانية داخل Download/My Memory Backup */
        @JavascriptInterface fun encBackup(email: String, password: String) {
            io.execute {
                try {
                    val r = EncryptedBackup.backupAll(this@MainActivity, email, password) { done, total ->
                        js("MM.onProgress($done,$total,'')")
                    }
                    android.util.Log.i("MyMemory", "encbackup done: $r")
                    js("MM.onEncBackupDone(${JSONObject.quote(r.toString())})")
                } catch (e: Exception) {
                    writeErr("encbackup", e)
                    js("MM.onError(${JSONObject.quote(e.message ?: "فشل النسخ المشفّر")})")
                }
            }
        }

        @JavascriptInterface fun encList(email: String, password: String): String {
            return try {
                EncryptedBackup.listItems(email, password).toString()
            } catch (e: Exception) {
                JSONObject().put("error", e.message ?: "تعذّر فتح النسخة — تأكد من البريد وكلمة السر").toString()
            }
        }

        @JavascriptInterface fun encRestore(email: String, password: String, storedJson: String, policy: String) {
            io.execute {
                try {
                    val arr = JSONArray(storedJson)
                    val list = (0 until arr.length()).map { arr.getString(it) }
                    val r = EncryptedBackup.restoreItems(this@MainActivity, email, password, list, policy)
                    android.util.Log.i("MyMemory", "encrestore done: $r")
                    js("MM.onRestoreDone(${JSONObject.quote(r.toString())})")
                } catch (e: Exception) {
                    writeErr("encrestore", e)
                    js("MM.onError(${JSONObject.quote(e.message ?: "فشل الاسترجاع")})")
                }
            }
        }

        @JavascriptInterface fun chooseBackupFile() {
            runOnUiThread { openDoc.launch(arrayOf("*/*")) }
        }

        @JavascriptInterface fun startRestore(json: String, uri: String) {
            val req = JSONObject(json)
            io.execute {
                try {
                    val r = engine.restore(Uri.parse(uri), req.optString("password").ifEmpty { null },
                        req.optString("answer").ifEmpty { null }, req.optString("policy", "skip"),
                        req.optString("account_email", "")) { done, total, path ->
                        js("MM.onProgress($done,$total,${JSONObject.quote(path)})")
                    }
                    File(filesDir, "last_restore.json").writeText(r.toString())
                    android.util.Log.i("MyMemory", "restore done: $r")
                    js("MM.onRestoreDone(${JSONObject.quote(r.toString())})")
                } catch (e: Exception) {
                    writeErr("restore", e)
                    js("MM.onError(${JSONObject.quote(e.message ?: "فشل الاستعادة")})")
                }
            }
        }

        /** يقرأ النص العربي من صورة (base64) على الجهاز. يرجّع نص فاضي لو ما فيه نص. */
        @JavascriptInterface fun ocrImage(b64: String): String {
            return try {
                val bytes = Base64.decode(b64, Base64.NO_WRAP)
                val t = Ocr.text(this@MainActivity, bytes)
                if (t.length > 6000) t.substring(0, 6000) else t
            } catch (e: Throwable) {
                android.util.Log.i("MyMemory", "ocrImage failed $e")
                ""
            }
        }

        @JavascriptInterface fun putAppFile(name: String, b64: String) {
            File(filesDir, "app").mkdirs()
            File(filesDir, "app/" + name.replace("/", "_")).writeBytes(Base64.decode(b64, Base64.NO_WRAP))
        }

        /** كتابة ملفات كبيرة على أجزاء (بدون base64 لكامل الملف في الذاكرة). */
        @JavascriptInterface fun beginAppFile(name: String) {
            try { File(filesDir, "app").mkdirs(); File(filesDir, "app/" + name.replace("/", "_")).delete() } catch (e: Exception) { }
        }

        @JavascriptInterface fun appendAppFile(name: String, b64: String): Boolean {
            return try {
                File(filesDir, "app/" + name.replace("/", "_")).appendBytes(android.util.Base64.decode(b64, android.util.Base64.NO_WRAP))
                true
            } catch (e: Exception) { writeErr("appendAppFile", e); false }
        }

        @JavascriptInterface fun endAppFile(name: String): Long {
            return try { File(filesDir, "app/" + name.replace("/", "_")).length() } catch (e: Exception) { 0L }
        }

        @JavascriptInterface fun getAppFile(name: String): String {
            val f = File(filesDir, "app/" + name.replace("/", "_"))
            if (!f.exists()) return ""
            return Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
        }

        @JavascriptInterface fun hasBiometric(): Boolean = biometricAvailable()

        /** "ok" = fingerprint ready, "none" = hardware there but nothing enrolled, "no" = unsupported. */
        @JavascriptInterface fun biometricState(): String {
            val code = androidx.biometric.BiometricManager.from(this@MainActivity)
                .canAuthenticate(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK)
            return when (code) {
                androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS -> "ok"
                androidx.biometric.BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none"
                else -> "no"
            }
        }

        @JavascriptInterface fun openFingerprintSettings() {
            runOnUiThread {
                try {
                    startActivity(android.content.Intent(android.provider.Settings.ACTION_FINGERPRINT_ENROLL))
                } catch (e: Exception) {
                    try {
                        startActivity(android.content.Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS))
                    } catch (e2: Exception) { writeErr("fingerprint-settings", e2) }
                }
            }
        }

        @JavascriptInterface fun biometricEnabled(): Boolean = prefs().getBoolean("bio_lock", false)

        @JavascriptInterface fun setBiometric(on: Boolean): Boolean {
            if (on && !biometricAvailable()) return false
            prefs().edit().putBoolean("bio_lock", on).apply()
            if (on) runOnUiThread { promptBiometric() }
            return true
        }

        /** The page asks for a share that arrived before it finished loading. */
        @JavascriptInterface fun takePendingShare(): String {
            val s = pendingShare ?: return ""
            pendingShare = null
            android.util.Log.i("MyMemory", "takePendingShare -> " + s)
            return s.toString()
        }

        @JavascriptInterface fun startVoice() {
            if (androidx.core.content.ContextCompat.checkSelfPermission(this@MainActivity,
                    android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                runOnUiThread { askMic.launch(android.Manifest.permission.RECORD_AUDIO) }
                return
            }
            try {
                val f = File(cacheDir, "voice_" + System.currentTimeMillis() + ".m4a")
                val r = if (Build.VERSION.SDK_INT >= 31)
                    android.media.MediaRecorder(this@MainActivity)
                else @Suppress("DEPRECATION") android.media.MediaRecorder()
                r.setAudioSource(android.media.MediaRecorder.AudioSource.MIC)
                r.setOutputFormat(android.media.MediaRecorder.OutputFormat.MPEG_4)
                r.setAudioEncoder(android.media.MediaRecorder.AudioEncoder.AAC)
                r.setAudioEncodingBitRate(96000)
                r.setAudioSamplingRate(44100)
                r.setOutputFile(f.absolutePath)
                r.prepare(); r.start()
                voiceRecorder = r; voiceFile = f
                android.util.Log.i("MyMemory", "voice recording started")
            } catch (e: Exception) { writeErr("voice-start", e); voiceRecorder = null; js("MM.onCapture('voice','', '', 0)") }
        }

        @JavascriptInterface fun stopVoice() {
            val r = voiceRecorder ?: return
            val f = voiceFile
            voiceRecorder = null; voiceFile = null
            try { r.stop() } catch (e: Exception) { writeErr("voice-stop", e) }
            try { r.release() } catch (e: Exception) { }
            if (f == null || !f.exists() || f.length() < 800) { js("MM.onCapture('voice','', '', 0)"); return }
            io.execute {
                try {
                    val name = "تسجيل " + java.text.SimpleDateFormat("yyyy-MM-dd HH-mm", java.util.Locale.US).format(java.util.Date()) + ".m4a"
                    val dest = File(filesDir, "app/voice_" + System.currentTimeMillis() + ".m4a")
                    f.copyTo(dest, overwrite = true)
                    android.util.Log.i("MyMemory", "voice saved ${dest.length()}")
                    js("MM.onCapture('voice', ${JSONObject.quote(dest.name)}, ${JSONObject.quote(name)}, ${dest.length()})")
                } catch (e: Exception) { writeErr("voice-save", e); js("MM.onCapture('voice','', '', 0)") }
            }
        }

        @JavascriptInterface fun takePhotoNow() {
            runOnUiThread {
                try {
                    val probe = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                    if (packageManager.resolveActivity(probe, 0) == null) {
                        android.util.Log.i("MyMemory", "no camera app resolved")
                        js("MM.onNoCamera()")
                        return@runOnUiThread
                    }
                    val f = File(cacheDir, "shot_" + System.currentTimeMillis() + ".jpg")
                    val u = androidx.core.content.FileProvider.getUriForFile(this@MainActivity, packageName + ".fileprovider", f)
                    photoUri = u
                    takePhoto.launch(u)
                } catch (e: Exception) { writeErr("photo-start", e); js("MM.onCapture('photo','', '', 0)") }
            }
        }

    /** Debug builds only: يجهّز صورتين في الكاش ويشغّل مسار PDF الحقيقي. */
    @JavascriptInterface fun mmTestPdf() {
        val dbg = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (!dbg) return
        Thread {
            try {
                val keys = org.json.JSONArray()
                for (i in 0 until 2) {
                    val f = File(cacheDir, "mmdoc_" + i + "_" + System.currentTimeMillis() + ".jpg")
                    val bmp = android.graphics.Bitmap.createBitmap(600, 800, android.graphics.Bitmap.Config.ARGB_8888)
                    val c = android.graphics.Canvas(bmp)
                    c.drawColor(android.graphics.Color.WHITE)
                    val p = android.graphics.Paint().apply { color = android.graphics.Color.BLACK; textSize = 48f }
                    c.drawText("صفحة " + (i + 1), 60f, 120f, p)
                    f.outputStream().use { o -> bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, o) }
                    keys.put(f.name)
                }
                makePdf(keys.toString(), "مستند تجربة.pdf")
            } catch (e: Exception) { writeErr("test-pdf", e); js("MM.onPdf('','',0)") }
        }.start()
    }

    /** Debug builds only: يحاكي صورة التُقطت بالكاميرا عبر نفس مسار الحفظ (لا يوجد كاميرا في المحاكي). */
    @JavascriptInterface fun mmTestPhoto() {
        val dbg = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (!dbg) return
        Thread {
            try {
                val src = File(cacheDir, "mmshot_" + System.currentTimeMillis() + ".jpg")
                val bmp = android.graphics.Bitmap.createBitmap(320, 240, android.graphics.Bitmap.Config.ARGB_8888)
                android.graphics.Canvas(bmp).drawColor(android.graphics.Color.rgb(14, 124, 107))
                src.outputStream().use { o -> bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, o) }
                val name = "IMG_" + System.currentTimeMillis() + ".jpg"
                val dest = File(filesDir, "app/" + name)
                dest.parentFile?.mkdirs()
                src.inputStream().use { i -> dest.outputStream().use { o -> i.copyTo(o) } }
                android.util.Log.i("MyMemory", "test photo ${dest.length()}")
                js("MM.onCapture('photo', ${JSONObject.quote(name)}, ${JSONObject.quote("صورة " + name)}, ${dest.length()})")
            } catch (e: Exception) { writeErr("test-photo", e); js("MM.onCapture('photo','', '', 0)") }
        }.start()
    }

        /** Shares a file we own (backup archive or an app attachment) to Drive / another phone. */
        /** «مسح مستند»: يجمع صور الكاميرا في ملف PDF واحد داخل الجوال. */
        @JavascriptInterface fun makePdf(keysJson: String, name: String) {
            Thread {
                try {
                    val arr = org.json.JSONArray(keysJson)
                    val doc = android.graphics.pdf.PdfDocument()
                    val paint = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
                    var page = 0
                    for (k in 0 until arr.length()) {
                        val f = File(cacheDir, arr.getString(k))
                        val bmp = android.graphics.BitmapFactory.decodeFile(f.absolutePath) ?: continue
                        page++
                        val info = android.graphics.pdf.PdfDocument.PageInfo.Builder(1240, 1754, page).create()
                        val pg = doc.startPage(info)
                        val c = pg.canvas
                        c.drawColor(android.graphics.Color.WHITE)
                        val sc = minOf(1240f / bmp.width, 1754f / bmp.height)
                        val dw = bmp.width * sc; val dh = bmp.height * sc
                        val left = (1240 - dw) / 2f; val top = (1754 - dh) / 2f
                        c.drawBitmap(bmp, null, android.graphics.RectF(left, top, left + dw, top + dh), paint)
                        doc.finishPage(pg)
                        bmp.recycle()
                    }
                    if (page == 0) throw IllegalStateException("ما فيه صور")
                    val out = File(filesDir, "app/scan_" + System.currentTimeMillis() + ".pdf")
                    out.parentFile?.mkdirs()
                    out.outputStream().use { o -> doc.writeTo(o) }
                    doc.close()
                    android.util.Log.i("MyMemory", "pdf made " + out.name + " " + out.length() + " pages=" + page)
                    js("MM.onPdf(" + JSONObject.quote(out.name) + "," + JSONObject.quote(name) + "," + out.length() + ")")
                } catch (e: Exception) { writeErr("pdf", e); js("MM.onPdf('','',0)") }
            }.start()
        }

        @JavascriptInterface fun shareOut(key: String, name: String, mime: String) {
            runOnUiThread {
                try {
                    val f = File(filesDir, "app/" + key)
                    if (!f.exists()) throw IllegalStateException("الملف مو موجود")
                    val uri = androidx.core.content.FileProvider.getUriForFile(this@MainActivity, packageName + ".fileprovider", f)
                    val i = Intent(Intent.ACTION_SEND).apply {
                        type = mime.ifEmpty { "application/octet-stream" }
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, name)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(i, "أرسل النسخة إلى"))
                } catch (e: Exception) { writeErr("share-out", e); js("MM.onShareOut(false)") }
            }
        }

        /** يفتح الملف بتطبيق الجوال المناسب: صورة/فيديو/صوت أو أي ملف (APK → المثبّت). */
        @JavascriptInterface fun openOut(key: String, mime: String, title: String): Boolean {
            return try {
                val f = File(filesDir, "app/" + key)
                if (!f.exists() || f.length() == 0L) return false
                val m = mime.ifBlank { "application/octet-stream" }
                val uri = androidx.core.content.FileProvider.getUriForFile(this@MainActivity, packageName + ".fileprovider", f)
                val i = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, m)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val r = packageManager.resolveActivity(i, 0)
                android.util.Log.i("MyMemory", "openOut " + m + " -> " + (r?.activityInfo?.name ?: "none"))
                if (r == null) return false
                runOnUiThread { try { startActivity(i) } catch (e: Exception) { writeErr("open-out", e) } }
                true
            } catch (e: Exception) {
                writeErr("open-out", e)
                false
            }
        }

        /** ينزّل ملف التطبيق إلى مجلد التنزيلات العام (بدون ورقة مشاركة). */
        @JavascriptInterface fun saveOut(key: String, name: String, mime: String): Boolean {
            return try {
                val f = File(filesDir, "app/" + key)
                if (!f.exists()) return false
                val nm = name.ifBlank { key }
                val m = mime.ifBlank { "application/octet-stream" }
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    val cv = android.content.ContentValues().apply {
                        put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, nm)
                        put(android.provider.MediaStore.MediaColumns.MIME_TYPE, m)
                        put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv)
                    if (uri == null) return false
                    contentResolver.openOutputStream(uri)?.use { out -> f.inputStream().use { it.copyTo(out) } }
                    true
                } else {
                    val dir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS)
                    dir.mkdirs()
                    val dest = File(dir, nm)
                    f.inputStream().use { i -> dest.outputStream().use { o -> i.copyTo(o) } }
                    true
                }
            } catch (e: Exception) { writeErr("save-out", e); false }
        }

        /** Shares the last backup straight from the document the system gave us. */
        /** مساحة الجهاز الحقيقية: الإجمالي والمتاح بالبايت. */
        @JavascriptInterface fun deviceStorage(): String {
            return try {
                val st = android.os.StatFs(android.os.Environment.getDataDirectory().path)
                "{\"total\":" + (st.blockCountLong * st.blockSizeLong) + ",\"free\":" + (st.availableBlocksLong * st.blockSizeLong) + "}"
            } catch (e: Exception) { "{}" }
        }

        /** هل فيه نسخة أخيرة على الجهاز (نسخة تلقائية أو يدوية)؟ */
        @JavascriptInterface fun hasLastBackup(): Boolean = File(filesDir, "last_backup.json").exists()

        @JavascriptInterface fun shareLastBackup() {
            runOnUiThread {
                try {
                    val f = File(filesDir, "last_backup.json")
                    if (!f.exists()) { js("MM.onShareOut(false)"); return@runOnUiThread }
                    val o = JSONObject(f.readText())
                    val uri = Uri.parse(o.optString("uri"))
                    val i = Intent(Intent.ACTION_SEND).apply {
                        type = "application/octet-stream"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, o.optString("name"))
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(i, "أرسل النسخة إلى"))
                } catch (e: Exception) { writeErr("share-backup", e); js("MM.onShareOut(false)") }
            }
        }

        @JavascriptInterface fun scheduleReminder(id: String, title: String, body: String, atMillis: Long) {
            try {
                Reminders.schedule(this@MainActivity, id, title, body, atMillis)
                js("MM.onReminder(true)")
            } catch (e: Exception) { writeErr("reminder", e); js("MM.onReminder(false)") }
        }

        @JavascriptInterface fun cancelReminder(id: String) {
            try { Reminders.cancel(this@MainActivity, id) } catch (e: Exception) { }
        }

        @JavascriptInterface fun notifyNow(title: String, body: String) {
            try { Reminders.show(this@MainActivity, title, body) } catch (e: Exception) { writeErr("notify", e) }
        }

        @JavascriptInterface fun askNotifications() {
            try { Reminders.ensureChannel(this@MainActivity) } catch (e: Exception) { }
        }

        @JavascriptInterface fun finishApp() { runOnUiThread { finish() } }

        @JavascriptInterface fun autoBackupEnabled(): Boolean = AutoBackup.enabled(this@MainActivity)
        @JavascriptInterface fun setAutoBackup(on: Boolean) { AutoBackup.setEnabled(this@MainActivity, on) }
        @JavascriptInterface fun autoBackupInfo(): String {
            val last = AutoBackup.lastRun(this@MainActivity)
            return try {
                org.json.JSONObject().put("enabled", AutoBackup.enabled(this@MainActivity))
                    .put("last", last).put("folder", AutoBackup.folder().absolutePath)
                    .put("count", AutoBackup.count(this@MainActivity))
                    .toString()
            } catch (e: Exception) { "{}" }
        }
        @JavascriptInterface fun runAutoBackupNow(): String = AutoBackup.runNow(this@MainActivity)
        @JavascriptInterface fun autoChain(): String = AutoBackup.chainInfo(this@MainActivity)
        @JavascriptInterface fun restoreAuto(name: String, policy: String): String =
            AutoBackup.restoreOne(this@MainActivity, name, policy)
        @JavascriptInterface fun scheduleAutoBackup() { AutoBackup.scheduleNext(this@MainActivity) }
        @JavascriptInterface fun restoreTree(policy: String): String = TreeBackup.restore(this@MainActivity, policy)
        @JavascriptInterface fun treeFolder(): String = TreeBackup.ROOT
        @JavascriptInterface fun treeRunNow(): String {
            return try {
                val snap = java.io.File(filesDir, "app/snapshot.json")
                if (!snap.exists()) return "NO_DATA"
                val since = getSharedPreferences("mm", MODE_PRIVATE).getLong("tree_since", 0L)
                val n = TreeBackup.write(this@MainActivity, String(snap.readBytes(), Charsets.UTF_8), since)
                getSharedPreferences("mm", MODE_PRIVATE).edit().putLong("tree_since", System.currentTimeMillis()).apply()
                "OK: $n"
            } catch (e: Exception) { "ERR: ${e.message}" }
        }

        /**
         * يكتب نسخًا مقروءة من محتوى المستخدم في Download/ذاكرتي/<القسم>/<الاسم>.
         * الواردة من الواجهة: [{"section":"الصور","name":"x.jpg","src":"/path"},{"section":"النصوص","name":"عنوان.txt","text":"..."}]
         * المقفّل/المشفّر لا يُرسل من الواجهة أصلًا. الكتابة idempotent: نفس الاسم يُستبدل، ما يتكرر.
         */
        @JavascriptInterface fun exportTree(json: String): String {
            var ok = 0; var fail = 0
            try {
                val arr = org.json.JSONArray(json)
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val section = o.optString("section").ifEmpty { "ملفات" }
                    val name = o.optString("name").ifEmpty { "ملف-$i.txt" }
                    val text = o.optString("text", "")
                    val src = o.optString("src", "")
                    val b64 = o.optString("b64", "")
                    val srcApp = o.optString("srcApp", "")
                    if (writePublicTree("Download/ذاكرتي/$section", name, text, src, b64, srcApp)) ok++ else fail++
                }
            } catch (e: Exception) { writeErr("export-tree", e); return "{\"error\":\"${e.message}\"}" }
            return "{\"ok\":$ok,\"fail\":$fail}"
        }

        private fun writePublicTree(rel: String, name: String, text: String, src: String, b64: String, srcApp: String): Boolean {
            return try {
                val res = contentResolver
                val sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?"
                var id: Long? = null
                res.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    arrayOf(MediaStore.MediaColumns._ID), sel, arrayOf("$rel/", name), null)?.use { c ->
                    if (c.moveToFirst()) id = c.getLong(0)
                }
                val uri = if (id != null) android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id!!)
                else {
                    val v = android.content.ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                        put(MediaStore.MediaColumns.MIME_TYPE, if (src.isNotEmpty()) "application/octet-stream" else "text/plain")
                        put(MediaStore.MediaColumns.RELATIVE_PATH, rel)
                        put(MediaStore.MediaColumns.IS_PENDING, 1)
                    }
                    res.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return false
                }
                val appFile = if (srcApp.isNotEmpty()) java.io.File(filesDir, "app/" + srcApp.replace("/", "_")) else null
                val hasAppFile = appFile != null && appFile.exists() && appFile.length() > 0L
                val bytes = when {
                    hasAppFile -> null   /* ننسخه بالتدوير من الملف مباشرة، بدون تحميله في الذاكرة */
                    b64.isNotEmpty() -> android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
                    else -> null
                }
                res.openOutputStream(uri, "wt")?.use { out ->
                    if (hasAppFile) appFile!!.inputStream().use { it.copyTo(out, 1 shl 20) }
                    else if (bytes != null && bytes.isNotEmpty()) out.write(bytes)
                    else {
                        val f = if (src.isNotEmpty()) java.io.File(src) else null
                        if (f != null && f.exists() && f.length() > 0L) f.inputStream().use { it.copyTo(out) }
                        else out.write(text.toByteArray(Charsets.UTF_8))
                    }
                }
                res.update(uri, android.content.ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                true
            } catch (e: Exception) { writeErr("export-write", e); false }
        }

        /** Real installed versionName (e.g. 3.6.2-native) so the UI never shows a stale hardcoded number. */
        @JavascriptInterface fun appVersionName(): String {
            return try {
                val pi = packageManager.getPackageInfo(packageName, 0)
                (pi.versionName ?: "").replace("-native", "")
            } catch (e: Exception) { "" }
        }

        /** Bottom system inset in dp, so the web UI pads exactly once instead of guessing 26px. */
        @JavascriptInterface fun bottomInsetDp(): Int {
            return try {
                val v = window.decorView
                val insets = androidx.core.view.ViewCompat.getRootWindowInsets(v)
                if (insets == null) 0 else {
                    val px = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars()).bottom
                    (px / resources.displayMetrics.density).toInt()
                }
            } catch (e: Exception) { 0 }
        }

        @JavascriptInterface fun appVersionCode(): Int {
            return try {
                val pi = packageManager.getPackageInfo(packageName, 0)
                if (android.os.Build.VERSION.SDK_INT >= 28) pi.longVersionCode.toInt()
                else @Suppress("DEPRECATION") pi.versionCode
            } catch (e: Exception) { 0 }
        }

        /** Downloads the new APK and hands it to the system installer (data stays, same signing key). */
        @JavascriptInterface fun installUpdate(url: String) {
            // أندرويد 8+ يطلب إذن "تثبيت تطبيقات غير معروفة" لهذا التطبيق. نفحصه قبل التنزيل
            // ونجهز المستخدم: نفتح له صفحة الإذن مباشرة برسالة واضحة، بدل ما ينفاجأ بنافذة النظام.
            if (android.os.Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
                runOnUiThread {
                    js("MM.onUpdate('needperm')")
                    try {
                        startActivity(android.content.Intent(
                            android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            android.net.Uri.parse("package:$packageName")))
                    } catch (e: Exception) { }
                }
                return
            }
            /* التنزيل عبر DownloadManager: يكمّل لو خرج من التطبيق أو سكّره، ويطلع إشعار تقدّم من النظام */
            try {
                val dm = getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                val req = android.app.DownloadManager.Request(android.net.Uri.parse(url))
                    .setTitle("تحديث ذاكرتي")
                    .setDescription("ننزّل النسخة الجديدة…")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(this@MainActivity, android.os.Environment.DIRECTORY_DOWNLOADS, "update.apk")
                    .setAllowedOverMetered(true)
                    .setAllowedOverRoaming(true)
                val id = dm.enqueue(req)
                prefs().edit().putLong("update_dl_id", id).apply()
                android.util.Log.i("MyMemory", "update enqueued id=" + id)
                registerUpdateReceiver()
                js("MM.onUpdate('downloading')")
            } catch (e: Exception) {
                writeErr("update-enqueue", e)
                js("MM.onUpdate('bad')")
            }
        }

        /** يفحص تنزيل التحديث: لو خلص يفتح المثبّت، ولو فشل يقول للواجهة */
        fun checkPendingUpdate() {
            val id = prefs().getLong("update_dl_id", -1L)
            if (id <= 0L) return
            try {
                val dm = getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                dm.query(android.app.DownloadManager.Query().setFilterById(id))?.use { c ->
                    if (!c.moveToFirst()) return
                    val status = c.getInt(c.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS))
                    android.util.Log.i("MyMemory", "update status=" + status + " id=" + id)
                    when (status) {
                        android.app.DownloadManager.STATUS_SUCCESSFUL -> {
                            val uri = dm.getUriForDownloadedFile(id)
                            prefs().edit().putLong("update_dl_id", -1L).apply()
                            if (uri == null) { js("MM.onUpdate('bad')"); return }
                            runOnUiThread {
                                try {
                                    val i = android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
                                        setDataAndType(uri, "application/vnd.android.package-archive")
                                        addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                                android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                                    }
                                    startActivity(i)
                                    js("MM.onUpdate('installer')")
                                } catch (e: Exception) { writeErr("update-intent", e); js("MM.onUpdate('bad')") }
                            }
                        }
                        android.app.DownloadManager.STATUS_FAILED -> {
                            prefs().edit().putLong("update_dl_id", -1L).apply()
                            js("MM.onUpdate('bad')")
                        }
                        else -> { }
                    }
                }
            } catch (e: Exception) { writeErr("update-check", e) }
        }

        private var updateReceiver: android.content.BroadcastReceiver? = null
        fun registerUpdateReceiver() {
            if (updateReceiver != null) return
            val r = object : android.content.BroadcastReceiver() {
                override fun onReceive(c: android.content.Context?, i: android.content.Intent?) {
                    val id = prefs().getLong("update_dl_id", -1L)
                    if (id <= 0L) return
                    val done = i?.getLongExtra(android.app.DownloadManager.EXTRA_DOWNLOAD_ID, -1L) ?: -1L
                    if (done != id) return
                    checkPendingUpdate()
                }
            }
            updateReceiver = r
            try {
                androidx.core.content.ContextCompat.registerReceiver(this@MainActivity, r,
                    android.content.IntentFilter(android.app.DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                    androidx.core.content.ContextCompat.RECEIVER_EXPORTED)
            } catch (e: Exception) { writeErr("update-receiver", e) }
        }

        @JavascriptInterface fun scanStorage(): String {
            return try { engine.scan().toString() } catch (e: Exception) { writeErr("scan", e); "{}" }
        }

        @JavascriptInterface fun deleteFile(path: String): Boolean {
            val ok = try { engine.deleteOne(path) } catch (e: Exception) { writeErr("delete", e); false }
            android.util.Log.i("MyMemory", "delete $path -> $ok")
            return ok
        }

        @JavascriptInterface fun recordError(msg: String) {
            writeErr("js", RuntimeException(msg))
        }

        @JavascriptInterface fun listAppFiles(): String {
            val d = File(filesDir, "app")
            val arr = org.json.JSONArray()
            d.listFiles()?.forEach { arr.put(it.name) }
            return arr.toString()
        }
    }
}
