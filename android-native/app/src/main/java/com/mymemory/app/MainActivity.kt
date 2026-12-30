package com.mymemory.app

import android.content.Intent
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
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private val engine by lazy { BackupEngine(this) }
    private val io = Executors.newSingleThreadExecutor()
    private var pendingBackup: JSONObject? = null
    private var pendingOpen: String? = null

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
                    req.optString("app_data", "{}"), req.optString("roots", "")) { done, total, path -> js("MM.onProgress($done,$total,${JSONObject.quote(path)})") }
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
        val enabled = prefs().getBoolean("bio_lock", false)
        if (enabled && System.currentTimeMillis() - prefs().getLong("paused_at", 0) > 60_000) promptBiometric()
    }

    override fun onPause() {
        super.onPause()
        prefs().edit().putLong("paused_at", System.currentTimeMillis()).apply()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
            }
        }
        web.webChromeClient = object : WebChromeClient() {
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
        web.addJavascriptInterface(Bridge(), "MMNative")
        pendingOpen = intent?.getStringExtra("restore_uri")
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript(code, null) }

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

        @JavascriptInterface fun chooseBackupFile() {
            runOnUiThread { openDoc.launch(arrayOf("*/*")) }
        }

        @JavascriptInterface fun startRestore(json: String, uri: String) {
            val req = JSONObject(json)
            io.execute {
                try {
                    val r = engine.restore(Uri.parse(uri), req.optString("password").ifEmpty { null },
                        req.optString("answer").ifEmpty { null }, req.optString("policy", "skip")) { done, total, path ->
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

        @JavascriptInterface fun putAppFile(name: String, b64: String) {
            File(filesDir, "app").mkdirs()
            File(filesDir, "app/" + name.replace("/", "_")).writeBytes(Base64.decode(b64, Base64.NO_WRAP))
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

        @JavascriptInterface fun appVersionCode(): Int {
            return try {
                val pi = packageManager.getPackageInfo(packageName, 0)
                if (android.os.Build.VERSION.SDK_INT >= 28) pi.longVersionCode.toInt()
                else @Suppress("DEPRECATION") pi.versionCode
            } catch (e: Exception) { 0 }
        }

        /** Downloads the new APK and hands it to the system installer (data stays, same signing key). */
        @JavascriptInterface fun installUpdate(url: String) {
            Thread {
                try {
                    val f = java.io.File(cacheDir, "update.apk")
                    if (f.exists()) f.delete()
                    val c = java.net.URL(url).openConnection()
                    c.connectTimeout = 20000
                    c.readTimeout = 120000
                    c.getInputStream().use { i -> f.outputStream().use { o -> i.copyTo(o) } }
                    android.util.Log.i("MyMemory", "update downloaded " + f.length() + " bytes")
                    if (f.length() < 500_000) {
                        writeErr("update", Exception("ملف التحديث صغير: " + f.length()))
                        js("MM.onUpdate('bad')")
                        return@Thread
                    }
                    runOnUiThread {
                        try {
                            val uri = androidx.core.content.FileProvider.getUriForFile(
                                this@MainActivity, packageName + ".fileprovider", f)
                            val i = android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
                                setDataAndType(uri, "application/vnd.android.package-archive")
                                addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                        android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(i)
                            js("MM.onUpdate('installer')")
                        } catch (e: Exception) {
                            writeErr("update-intent", e)
                            js("MM.onUpdate('error')")
                        }
                    }
                } catch (e: Exception) {
                    writeErr("update-download", e)
                    js("MM.onUpdate('error')")
                }
            }.start()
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
