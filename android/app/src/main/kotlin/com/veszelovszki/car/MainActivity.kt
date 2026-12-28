package com.veszelovszki.car

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/** Shows the UI from the APK, and passes state in and the page's few wishes out. */
class MainActivity : Activity() {
    private var web: WebView? = null
    private val handler = Handler(Looper.getMainLooper())
    private var pageReady = false
    private var pushedVersion = -1L
    private var pushedAt = 0L

    /** Set by the page's own disconnect button, so coming back to the app doesn't undo it. */
    private var disconnected = false

    private val push = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            // Once a second even without news, since the page judges ages by the phone's clock.
            if (pageReady && (AppState.version != pushedVersion || now - pushedAt >= 1_000)) {
                pushedVersion = AppState.version
                pushedAt = now
                web?.evaluateJavascript("window.car?.receive(${AppState.toJson(System.currentTimeMillis())})", null)
            }
            handler.postDelayed(this, PUSH_EVERY_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showPage()
        if (!canConnect()) {
            AppState.setLink(Phase.NO_PERMISSION, "Needs the Nearby devices permission")
            askPermission()
        }
    }

    override fun onStart() {
        super.onStart()
        isVisible = true
        if (canConnect() && !disconnected) connect()
        web?.onResume()
        handler.post(push)
    }

    override fun onStop() {
        isVisible = false
        handler.removeCallbacks(push)
        web?.onPause()
        super.onStop()
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showPage() {
        pageReady = false
        val folder = if (assets.list("ui").orEmpty().contains("index.html")) "ui" else "plain"
        val files = WebViewAssetLoader.AssetsPathHandler(this)
        val loader = WebViewAssetLoader.Builder().addPathHandler("/") { path -> files.handle("$folder/$path") }.build()
        val page = WebView(this)
        page.setBackgroundColor(Color.BLACK)
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        page.addJavascriptInterface(Bridge(), "CarNative")
        page.webViewClient = object : WebViewClient() {
            /** Answers everything itself, so no request ever reaches the network. */
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse =
                loader.shouldInterceptRequest(request.url)?.takeIf { it.data != null }
                    ?: WebResourceResponse("text/plain", "utf-8", 404, "Not in the app", emptyMap(), ByteArrayInputStream(ByteArray(0)))

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            /** Unhandled, this takes the whole process with it, and the car's readings too. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                AppState.log("The page's process ended (crashed: ${detail.didCrash()}), loading it again")
                view.destroy()
                web = null
                handler.postDelayed({ if (!isDestroyed) showPage() }, 1_000)
                return true
            }
        }
        web = page
        setContentView(page)
        page.loadUrl(PAGE)
    }

    /** Exactly the methods in docs/architecture.md. They arrive on the WebView's own thread. */
    private inner class Bridge {
        @JavascriptInterface fun ready() = runOnUiThread {
            pageReady = true
            pushedVersion = -1
        }

        @JavascriptInterface fun connect() = runOnUiThread { if (canConnect()) this@MainActivity.connect() else askPermission() }

        @JavascriptInterface fun disconnect() = runOnUiThread {
            disconnected = true
            CarService.stop(this@MainActivity)
        }

        @JavascriptInterface fun openBluetoothSettings() = runOnUiThread {
            startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
        }

        @JavascriptInterface fun setKeepScreenOn(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun connect() {
        disconnected = false
        CarService.start(this, "the app is open")
        // The one-time question about the adapter. Never over a drive.
        if (AppState.link.phase != Phase.LIVE) AdapterLink.askOnce(this)
    }

    private fun canConnect() =
        checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun askPermission() = requestPermissions(
        arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.POST_NOTIFICATIONS), 1,
    )

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (canConnect()) return connect()
        AppState.setLink(Phase.NO_PERMISSION, "Needs the Nearby devices permission")
        // After two refusals Android stops asking, and only its settings page helps.
        if (grantResults.isNotEmpty() && !shouldShowRequestPermissionRationale(Manifest.permission.BLUETOOTH_CONNECT)) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        }
    }

    companion object {
        private const val PAGE = "https://${WebViewAssetLoader.DEFAULT_DOMAIN}/index.html"
        private const val PUSH_EVERY_MS = 200L

        @Volatile var isVisible = false
            private set
    }
}
