package com.flickchat.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "ScreenShare")
class ScreenSharePlugin : Plugin(), ScreenShareManager.Listener {

    @PluginMethod
    fun isSupported(call: PluginCall) {
        val ret = JSObject()
        ret.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP)
        call.resolve(ret)
    }

    @PluginMethod
    fun startCapture(call: PluginCall) {
        if (ScreenShareManager.isActive()) {
            val ret = JSObject()
            ret.put("started", true)
            call.resolve(ret)
            return
        }

        val act = activity
        if (act == null) {
            call.reject("Android activity unavailable for screen capture.")
            return
        }

        val projectionManager =
            act.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        if (projectionManager == null) {
            call.reject("MediaProjectionManager is unavailable on this device.")
            return
        }

        val captureIntent = projectionManager.createScreenCaptureIntent()
        startActivityForResult(call, captureIntent, "handleScreenCaptureResult")
    }

    @ActivityCallback
    fun handleScreenCaptureResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return

        val data: Intent? = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            call.reject("Screen share permission was cancelled or denied.")
            return
        }

        val appCtx = context.applicationContext
        val startEpoch = ScreenShareService.prepareStart()
        val startServiceIntent = Intent(appCtx, ScreenShareService::class.java).apply {
            action = ScreenShareService.ACTION_START
            putExtra(ScreenShareService.EXTRA_START_EPOCH, startEpoch)
        }

        try {
            ContextCompat.startForegroundService(appCtx, startServiceIntent)
        } catch (err: Throwable) {
            ScreenShareService.clearCallbacksForEpoch(startEpoch)
            call.reject("Unable to start Android screen-share foreground service: ${err.message}")
            return
        }

        var settled = false
        val mainHandler = Handler(Looper.getMainLooper())

        fun rejectOnce(message: String) {
            if (settled) return
            settled = true
            ScreenShareService.clearCallbacksForEpoch(startEpoch)
            call.reject(message)
        }

        fun beginProjection() {
            if (settled) return
            if (!ScreenShareService.isForegroundActive()) {
                val reason = ScreenShareService.getLastStartError()
                    ?: "Android screen-share foreground service is not active."
                rejectOnce("Unable to capture device screen: $reason")
                return
            }
            settled = true
            ScreenShareService.clearCallbacksForEpoch(startEpoch)
            try {
                val (width, height) = ScreenShareManager.start(
                    appCtx,
                    result.resultCode,
                    data,
                    this
                )
                val ret = JSObject()
                ret.put("started", true)
                ret.put("width", width)
                ret.put("height", height)
                call.resolve(ret)
            } catch (err: Throwable) {
                ScreenShareManager.stop(appCtx, "start_failed")
                call.reject("Unable to capture device screen: ${err.message}")
            }
        }

        ScreenShareService.runWhenForegroundReady {
            mainHandler.post { beginProjection() }
        }

        ScreenShareService.runOnForegroundFailed { errorMessage ->
            mainHandler.post {
                rejectOnce("Unable to start Android screen-share foreground service: $errorMessage")
            }
        }

        // Safety timeout: never invoke getMediaProjection() before foreground promotion on Android 14+
        mainHandler.postDelayed({
            if (!settled) {
                if (ScreenShareService.isForegroundActive()) {
                    beginProjection()
                } else {
                    val reason = ScreenShareService.getLastStartError()
                    if (reason != null) {
                        rejectOnce("Unable to start Android screen-share foreground service: $reason")
                    } else {
                        rejectOnce("Android screen-share foreground service did not start in time. Please try again.")
                    }
                }
            }
        }, 3500L)
    }

    @PluginMethod
    fun stopCapture(call: PluginCall) {
        ScreenShareManager.stop(context.applicationContext, "user_stopped")
        val ret = JSObject()
        ret.put("stopped", true)
        call.resolve(ret)
    }

    override fun onFrame(dataUrl: String, width: Int, height: Int) {
        val payload = JSObject().apply {
            put("dataUrl", dataUrl)
            put("width", width)
            put("height", height)
        }
        notifyListeners("screenShareFrame", payload)
    }

    override fun onStopped(reason: String) {
        val payload = JSObject().apply {
            put("reason", reason)
        }
        notifyListeners("screenShareStopped", payload)
    }

    override fun handleOnDestroy() {
        ScreenShareManager.stop(context.applicationContext, "activity_destroyed")
        super.handleOnDestroy()
    }
}
