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

class ScreenShareService : Service() {

    companion object {
        const val ACTION_START = "com.flickchat.app.action.START_SCREEN_SHARE"
        const val ACTION_STOP = "com.flickchat.app.action.STOP_SCREEN_SHARE"
        private const val CHANNEL_ID = "flick_screen_share"
        private const val NOTIFICATION_ID = 4109

        @Volatile
        private var foregroundStarted = false

        @Volatile
        private var readyCallbacks: MutableList<() -> Unit> = mutableListOf()

        fun isForegroundActive(): Boolean = foregroundStarted

        fun runWhenForegroundReady(callback: () -> Unit) {
            synchronized(this) {
                if (foregroundStarted) {
                    callback()
                } else {
                    readyCallbacks.add(callback)
                }
            }
        }

        private fun notifyForegroundStarted() {
            val pending: List<() -> Unit>
            synchronized(this) {
                foregroundStarted = true
                pending = readyCallbacks.toList()
                readyCallbacks.clear()
            }
            pending.forEach { it() }
        }

        private fun markForegroundStopped() {
            synchronized(this) {
                foregroundStarted = false
                readyCallbacks.clear()
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                ScreenShareManager.stop(applicationContext, "notification_stop")
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                promoteToForeground()
                notifyForegroundStarted()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        ScreenShareManager.stop(applicationContext, "task_removed")
        stopForegroundCompat()
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        markForegroundStopped()
        super.onDestroy()
    }

    private fun promoteToForeground() {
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

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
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
