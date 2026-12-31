package com.flickchat.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class ScreenShareService : Service() {

    companion object {
        const val ACTION_START = "com.flickchat.app.action.START_SCREEN_SHARE"
        const val ACTION_STOP = "com.flickchat.app.action.STOP_SCREEN_SHARE"
        const val EXTRA_START_EPOCH = "com.flickchat.app.extra.START_EPOCH"
        private const val CHANNEL_ID = "flick_screen_share"
        private const val NOTIFICATION_ID = 4109

        @Volatile
        private var foregroundStarted = false

        @Volatile
        private var activeEpoch = 0L

        @Volatile
        private var currentEpoch = 0L

        @Volatile
        private var lastStartError: String? = null

        private val readyCallbacks: MutableList<Pair<Long, () -> Unit>> = mutableListOf()
        private val failureCallbacks: MutableList<Pair<Long, (String) -> Unit>> = mutableListOf()

        fun isForegroundActive(): Boolean = foregroundStarted

        fun getLastStartError(): String? = lastStartError

        fun prepareStart(): Long {
            synchronized(this) {
                currentEpoch += 1L
                foregroundStarted = false
                lastStartError = null
                return currentEpoch
            }
        }

        fun markStopping() {
            synchronized(this) {
                foregroundStarted = false
                activeEpoch = 0L
            }
        }

        fun runWhenForegroundReady(callback: () -> Unit) {
            val epochToWatch: Long
            var invokeImmediately = false
            synchronized(this) {
                epochToWatch = currentEpoch
                if (foregroundStarted && activeEpoch == epochToWatch) {
                    invokeImmediately = true
                } else {
                    readyCallbacks.add(Pair(epochToWatch, callback))
                }
            }
            if (invokeImmediately) {
                callback()
            }
        }

        fun runOnForegroundFailed(callback: (String) -> Unit) {
            val epochToWatch: Long
            val existingError: String?
            synchronized(this) {
                epochToWatch = currentEpoch
                existingError = if (activeEpoch == epochToWatch) lastStartError else null
                if (existingError == null) {
                    failureCallbacks.add(Pair(epochToWatch, callback))
                }
            }
            if (existingError != null) {
                callback(existingError)
            }
        }

        fun clearCallbacksForEpoch(epoch: Long) {
            synchronized(this) {
                readyCallbacks.removeAll { it.first <= epoch }
                failureCallbacks.removeAll { it.first <= epoch }
            }
        }

        private fun notifyForegroundStarted(epoch: Long) {
            val pending: List<() -> Unit>
            synchronized(this) {
                if (epoch > 0L && epoch < currentEpoch) {
                    return
                }
                foregroundStarted = true
                activeEpoch = if (epoch > 0L) epoch else currentEpoch
                lastStartError = null
                pending = readyCallbacks.filter { it.first <= activeEpoch }.map { it.second }
                readyCallbacks.removeAll { it.first <= activeEpoch }
                failureCallbacks.removeAll { it.first <= activeEpoch }
            }
            pending.forEach { it() }
        }

        private fun notifyForegroundFailed(epoch: Long, errorMessage: String) {
            val pending: List<(String) -> Unit>
            synchronized(this) {
                if (epoch > 0L && epoch < currentEpoch) {
                    return
                }
                foregroundStarted = false
                activeEpoch = if (epoch > 0L) epoch else currentEpoch
                lastStartError = errorMessage
                pending = failureCallbacks.filter { it.first <= activeEpoch }.map { it.second }
                readyCallbacks.removeAll { it.first <= activeEpoch }
                failureCallbacks.removeAll { it.first <= activeEpoch }
            }
            pending.forEach { it(errorMessage) }
        }

        private fun markForegroundStopped() {
            synchronized(this) {
                foregroundStarted = false
                activeEpoch = 0L
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                markStopping()
                ScreenShareManager.stop(applicationContext, "notification_stop")
                stopForegroundCompat()
                stopSelf(startId)
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val epoch = intent.getLongExtra(EXTRA_START_EPOCH, currentEpoch)
                val promotedError = promoteToForeground()
                if (promotedError == null) {
                    notifyForegroundStarted(epoch)
                } else {
                    notifyForegroundFailed(epoch, promotedError)
                    stopSelf(startId)
                }
            }
            else -> {
                stopSelf(startId)
            }
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        markStopping()
        ScreenShareManager.stop(applicationContext, "task_removed")
        stopForegroundCompat()
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        markForegroundStopped()
        super.onDestroy()
    }

    private fun promoteToForeground(): String? {
        ensureNotificationChannel()

        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, ScreenShareService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("FLICK CHAT Screen Sharing")
            .setContentText("Your screen is currently being shared in an active call.")
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openPendingIntent)
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Stop Sharing",
                stopPendingIntent
            )
            .build()

        return try {
            val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType)
            null
        } catch (err: Throwable) {
            err.message ?: err.javaClass.simpleName
        }
    }

    private fun stopForegroundCompat() {
        markForegroundStopped()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            "Screen Sharing",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Active while sharing your screen in FLICK CHAT calls"
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)
    }
}
