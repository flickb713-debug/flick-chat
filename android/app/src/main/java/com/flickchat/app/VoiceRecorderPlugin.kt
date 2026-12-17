package com.flickchat.app

import android.Manifest
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

@CapacitorPlugin(
    name = "VoiceRecorder",
    permissions = [
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")
    ]
)
class VoiceRecorderPlugin : Plugin() {

    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null
    private var startedAtMs: Long = 0L
    private val rawSamples = mutableListOf<Double>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var meterRunnable: Runnable? = null

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        val granted = getPermissionState("microphone") == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("microphone", call, "handleRequestPermission")
    }

    @PermissionCallback
    fun handleRequestPermission(call: PluginCall?) {
        if (call == null) return
        val granted = getPermissionState("microphone") == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun startRecording(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "handleStartAfterPermission")
            return
        }
        beginRecordingInternal(call)
    }

    @PermissionCallback
    fun handleStartAfterPermission(call: PluginCall?) {
        if (call == null) return
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Microphone permission denied. Allow microphone access in Android App Settings.")
            return
        }
        beginRecordingInternal(call)
    }

    private fun beginRecordingInternal(call: PluginCall) {
        stopAndDiscardInternal()

        val file = File(context.cacheDir, "flick-voice-${System.currentTimeMillis()}.m4a")
        val mr = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }

        try {
            mr.setAudioSource(MediaRecorder.AudioSource.MIC)
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            mr.setAudioChannels(1)
            mr.setAudioSamplingRate(44100)
            mr.setAudioEncodingBitRate(96000)
            mr.setMaxDuration(180_000)
            mr.setOutputFile(file.absolutePath)
            mr.prepare()
            mr.start()

            recorder = mr
            outputFile = file
            startedAtMs = System.currentTimeMillis()
            rawSamples.clear()
            startAmplitudeMeter()

            call.resolve(JSObject().put("recording", true))
        } catch (err: Throwable) {
            try {
                mr.reset()
                mr.release()
            } catch (_: Throwable) {}
            try {
                if (file.exists()) file.delete()
            } catch (_: Throwable) {}
            recorder = null
            outputFile = null
            call.reject("Unable to start native microphone recording: ${err.message}")
        }
    }

    @PluginMethod
    fun stopRecording(call: PluginCall) {
        stopAmplitudeMeter()
        val mr = recorder
        val file = outputFile
        recorder = null
        outputFile = null

        if (mr == null || file == null) {
            call.reject("No active voice recording session.")
            return
        }

        var stopError: Throwable? = null
        try {
            mr.stop()
        } catch (err: Throwable) {
            stopError = err
        } finally {
            try {
                mr.reset()
            } catch (_: Throwable) {}
            try {
                mr.release()
            } catch (_: Throwable) {}
        }

        if (stopError != null || !file.exists() || file.length() < 128L) {
            try {
                if (file.exists()) file.delete()
            } catch (_: Throwable) {}
            call.reject("Recording was too short. Hold or speak slightly longer and try again.")
            return
        }

        try {
            val bytes = file.readBytes()
            val durationSec = resolveDurationSeconds(file, startedAtMs)
            val peaks = downsamplePeaks(rawSamples, 32)
            val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)

            val peaksArray = JSArray()
            peaks.forEach { peaksArray.put(it) }

            val ret = JSObject().apply {
                put("base64", encoded)
                put("mimeType", "audio/mp4")
                put("fileName", "voice-${System.currentTimeMillis()}.m4a")
                put("durationSeconds", durationSec)
                put("peaks", peaksArray)
            }
            call.resolve(ret)
        } catch (err: Throwable) {
            call.reject("Failed to read recorded voice note: ${err.message}")
        } finally {
            try {
                if (file.exists()) file.delete()
            } catch (_: Throwable) {}
            rawSamples.clear()
        }
    }

    @PluginMethod
    fun cancelRecording(call: PluginCall) {
        stopAndDiscardInternal()
        call.resolve(JSObject().put("cancelled", true))
    }

    private fun startAmplitudeMeter() {
        stopAmplitudeMeter()
        val runnable = object : Runnable {
            override fun run() {
                val activeRecorder = recorder ?: return
                val amp = try {
                    activeRecorder.maxAmplitude
                } catch (_: Throwable) {
                    0
                }
                val linear = min(1.0, max(0.0, amp.toDouble() / 22000.0))
                val curved = min(1.0, max(0.08, sqrt(linear)))
                rawSamples.add(curved)
                val elapsedMs = max(0L, System.currentTimeMillis() - startedAtMs)
                notifyListeners(
                    "voiceRecordingAmplitude",
                    JSObject()
                        .put("level", curved)
                        .put("elapsedMs", elapsedMs)
                )
                mainHandler.postDelayed(this, 90L)
            }
        }
        meterRunnable = runnable
        mainHandler.postDelayed(runnable, 90L)
    }

    private fun stopAmplitudeMeter() {
        meterRunnable?.let { mainHandler.removeCallbacks(it) }
        meterRunnable = null
    }

    private fun stopAndDiscardInternal() {
        stopAmplitudeMeter()
        val mr = recorder
        val file = outputFile
        recorder = null
        outputFile = null
        rawSamples.clear()

        if (mr != null) {
            try {
                mr.stop()
            } catch (_: Throwable) {}
            try {
                mr.reset()
            } catch (_: Throwable) {}
            try {
                mr.release()
            } catch (_: Throwable) {}
        }
        if (file != null && file.exists()) {
            try {
                file.delete()
            } catch (_: Throwable) {}
        }
    }

    private fun resolveDurationSeconds(file: File, startMs: Long): Int {
        val elapsedFallback = max(1, ((System.currentTimeMillis() - startMs) / 1000.0).roundToInt())
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(file.absolutePath)
            val raw = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
            val ms = raw?.toLongOrNull() ?: 0L
            if (ms > 0L) max(1, (ms / 1000.0).roundToInt()) else elapsedFallback
        } catch (_: Throwable) {
            elapsedFallback
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {}
        }
    }

    private fun downsamplePeaks(samples: List<Double>, targetCount: Int): List<Double> {
        if (samples.isEmpty()) {
            return List(targetCount) { 0.25 }
        }
        if (samples.size <= targetCount) {
            return List(targetCount) { idx ->
                val srcIdx = ((idx.toDouble() / targetCount.toDouble()) * samples.size).toInt()
                    .coerceIn(0, samples.lastIndex)
                ((samples[srcIdx] * 100.0).roundToInt() / 100.0).coerceIn(0.1, 1.0)
            }
        }
        val bucketSize = samples.size.toDouble() / targetCount.toDouble()
        return List(targetCount) { i ->
            val start = (i * bucketSize).toInt().coerceIn(0, samples.lastIndex)
            val end = max(start + 1, ((i + 1) * bucketSize).toInt().coerceAtMost(samples.size))
            var peak = 0.1
            for (j in start until end) {
                if (samples[j] > peak) peak = samples[j]
            }
            ((peak * 100.0).roundToInt() / 100.0).coerceIn(0.1, 1.0)
        }
    }

    override fun handleOnDestroy() {
        stopAndDiscardInternal()
        super.handleOnDestroy()
    }
}
