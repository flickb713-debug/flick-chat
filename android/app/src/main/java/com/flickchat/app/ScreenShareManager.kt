package com.flickchat.app

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.view.WindowManager
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

object ScreenShareManager {

    interface Listener {
        fun onFrame(dataUrl: String, width: Int, height: Int)
        fun onStopped(reason: String)
    }

    private const val MAX_CAPTURE_DIMENSION = 720
    private const val FRAME_INTERVAL_MS = 75L
    private const val JPEG_QUALITY = 62

    private val lock = Any()
    private var mediaProjection: MediaProjection? = null
    private var projectionCallback: MediaProjection.Callback? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var handlerThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var listener: Listener? = null
    private var lastFrameTimestampMs = 0L
    private var active = false

    fun isActive(): Boolean = synchronized(lock) { active }

    fun start(
        context: Context,
        resultCode: Int,
        resultData: Intent,
        captureListener: Listener
    ): Pair<Int, Int> {
        stopInternal(context, emitStopped = false, reason = "restarted", stopForegroundService = false)

        val appContext = context.applicationContext
        val projectionManager =
            appContext.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = projectionManager.getMediaProjection(resultCode, resultData)
            ?: throw IllegalStateException("Android returned null MediaProjection.")

        val (width, height, densityDpi) = resolveScaledMetrics(appContext)
        val thread = HandlerThread("FlickScreenCapture").apply { start() }
        val handler = Handler(thread.looper)

        val callback = object : MediaProjection.Callback() {
            override fun onStop() {
                stop(appContext, "system_revoked")
            }
        }

        // Android 14+ requires registering MediaProjection.Callback before creating VirtualDisplay
        projection.registerCallback(callback, handler)

        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        reader.setOnImageAvailableListener({ r ->
            processImageFrame(r, width, height)
        }, handler)

        val display = projection.createVirtualDisplay(
            "FlickChatScreenShare",
            width,
            height,
            densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            handler
        )

        synchronized(lock) {
            mediaProjection = projection
            projectionCallback = callback
            imageReader = reader
            virtualDisplay = display
            handlerThread = thread
            captureHandler = handler
            listener = captureListener
            lastFrameTimestampMs = 0L
            active = true
        }

        return Pair(width, height)
    }

    fun stop(context: Context, reason: String = "stopped") {
        val shouldStopService = reason != "notification_stop" && reason != "task_removed"
        stopInternal(context, emitStopped = true, reason = reason, stopForegroundService = shouldStopService)
    }

    private fun stopInternal(
        context: Context,
        emitStopped: Boolean,
        reason: String,
        stopForegroundService: Boolean
    ) {
        val prevListener: Listener?
        val wasActive: Boolean
        val proj: MediaProjection?
        val cb: MediaProjection.Callback?
        val display: VirtualDisplay?
        val reader: ImageReader?
        val thread: HandlerThread?

        synchronized(lock) {
            wasActive = active
            active = false
            prevListener = listener
            if (emitStopped) {
                listener = null
            }
            proj = mediaProjection
            cb = projectionCallback
            display = virtualDisplay
            reader = imageReader
            thread = handlerThread

            mediaProjection = null
            projectionCallback = null
            virtualDisplay = null
            imageReader = null
            handlerThread = null
            captureHandler = null
        }

        try {
            reader?.setOnImageAvailableListener(null, null)
        } catch (_: Throwable) {}
        try {
            display?.release()
        } catch (_: Throwable) {}
        try {
            reader?.close()
        } catch (_: Throwable) {}
        try {
            if (proj != null && cb != null) {
                proj.unregisterCallback(cb)
            }
        } catch (_: Throwable) {}
        try {
            proj?.stop()
        } catch (_: Throwable) {}
        try {
            thread?.quitSafely()
        } catch (_: Throwable) {}

        if (stopForegroundService) {
            ScreenShareService.markStopping()
            try {
                val stopIntent = Intent(context.applicationContext, ScreenShareService::class.java).apply {
                    action = ScreenShareService.ACTION_STOP
                }
                context.applicationContext.stopService(stopIntent)
            } catch (_: Throwable) {}
        }

        if (emitStopped && wasActive && prevListener != null) {
            Handler(Looper.getMainLooper()).post {
                prevListener.onStopped(reason)
            }
        }
    }

    private fun processImageFrame(reader: ImageReader, targetWidth: Int, targetHeight: Int) {
        var image: Image? = null
        try {
            image = reader.acquireLatestImage() ?: return

            val now = System.currentTimeMillis()
            if (now - lastFrameTimestampMs < FRAME_INTERVAL_MS) {
                return
            }
            lastFrameTimestampMs = now

            val currentListener = synchronized(lock) {
                if (!active) null else listener
            } ?: return

            val planes = image.planes
            if (planes.isEmpty()) return
            val buffer = planes[0].buffer
            buffer.rewind()
            val pixelStride = planes[0].pixelStride
            val rowStride = planes[0].rowStride
            val rowPadding = rowStride - pixelStride * targetWidth
            val paddedWidth = targetWidth + if (pixelStride > 0) rowPadding / pixelStride else 0

            val rawBitmap = Bitmap.createBitmap(
                max(targetWidth, paddedWidth),
                targetHeight,
                Bitmap.Config.ARGB_8888
            )
            rawBitmap.copyPixelsFromBuffer(buffer)

            val croppedBitmap = if (rawBitmap.width != targetWidth) {
                Bitmap.createBitmap(rawBitmap, 0, 0, targetWidth, targetHeight).also {
                    rawBitmap.recycle()
                }
            } else {
                rawBitmap
            }

            val baos = ByteArrayOutputStream()
            croppedBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, baos)
            croppedBitmap.recycle()

            val encoded = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            val dataUrl = "data:image/jpeg;base64,$encoded"
            currentListener.onFrame(dataUrl, targetWidth, targetHeight)
        } catch (_: Throwable) {
            // Ignore transient frame acquisition glitches while surface resizes
        } finally {
            try {
                image?.close()
            } catch (_: Throwable) {}
        }
    }

    private fun resolveScaledMetrics(context: Context): Triple<Int, Int, Int> {
        val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val densityDpi = context.resources.displayMetrics.densityDpi

        val rawWidth: Int
        val rawHeight: Int
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            rawWidth = max(bounds.width(), 360)
            rawHeight = max(bounds.height(), 640)
        } else {
            val metrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(metrics)
            rawWidth = max(metrics.widthPixels, 360)
            rawHeight = max(metrics.heightPixels, 640)
        }

        val maxSide = max(rawWidth, rawHeight)
        val scale = if (maxSide > MAX_CAPTURE_DIMENSION) {
            MAX_CAPTURE_DIMENSION.toFloat() / maxSide.toFloat()
        } else {
            1f
        }

        val evenWidth = max(2, ((rawWidth * scale).roundToInt() / 2) * 2)
        val evenHeight = max(2, ((rawHeight * scale).roundToInt() / 2) * 2)
        return Triple(evenWidth, evenHeight, densityDpi)
    }
}
