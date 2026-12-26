package com.flickchat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FlickDevicePlugin.class);
        registerPlugin(FlickGoogleAuthPlugin.class);
        registerPlugin(ScreenSharePlugin.class);
        registerPlugin(VoiceRecorderPlugin.class);
        registerPlugin(UnityAdsPlugin.class);
        super.onCreate(savedInstanceState);

        ensureNotificationChannels();

        try {
            CookieManager.getInstance().setAcceptCookie(true);
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                WebSettings settings = webView.getSettings();
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
            }
        } catch (Throwable ignored) {
            // Keep startup resilient on devices with restricted WebView initialization
        }

        Window window = getWindow();
        if (window != null) {
            int darkBg = Color.parseColor("#050505");
            window.getDecorView().setBackgroundColor(darkBg);
            WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, window.getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(false);
                controller.setAppearanceLightNavigationBars(false);
            }
        }

        // Android 15/16 (SDK 35/36) enforces edge-to-edge rendering. Apply system bar &
        // display cutout insets directly to the root content container so the status bar
        // clock/icons and bottom navigation bar never overlap headers or buttons.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#050505"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                view.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;

            NotificationChannel callChannel = new NotificationChannel(
                    "flick_calls_incoming",
                    "Incoming Voice & Video Calls",
                    NotificationManager.IMPORTANCE_HIGH
            );
            callChannel.setDescription("High priority alerts for incoming FLICK CHAT calls");
            callChannel.enableLights(true);
            callChannel.setLightColor(Color.WHITE);
            callChannel.enableVibration(true);
            callChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            AudioAttributes ringAttr = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .build();
            callChannel.setSound(
                    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                    ringAttr
            );
            manager.createNotificationChannel(callChannel);

            NotificationChannel messagesChannel = new NotificationChannel(
                    "flick_messages",
                    "Direct Messages",
                    NotificationManager.IMPORTANCE_HIGH
            );
            messagesChannel.setDescription("Direct message notifications");
            messagesChannel.enableVibration(true);
            manager.createNotificationChannel(messagesChannel);

            NotificationChannel invitesChannel = new NotificationChannel(
                    "flick_invites",
                    "Server & Friend Invitations",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            invitesChannel.setDescription("Group invitations and friend updates");
            manager.createNotificationChannel(invitesChannel);

            NotificationChannel generalChannel = new NotificationChannel(
                    "flick_general",
                    "General Notifications",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            generalChannel.setDescription("General FLICK CHAT alerts");
            manager.createNotificationChannel(generalChannel);
        } catch (Throwable ignored) {
            // Do not crash app startup if NotificationManager rejects channel registration
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        flushWebViewCookies();
    }

    @Override
    public void onStop() {
        super.onStop();
        flushWebViewCookies();
    }

    private void flushWebViewCookies() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {
            // Ignore when WebView CookieManager is unavailable during teardown
        }
    }
}
