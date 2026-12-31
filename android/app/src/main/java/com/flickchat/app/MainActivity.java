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
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                settings.setJavaScriptCanOpenWindowsAutomatically(false);
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setLoadsImagesAutomatically(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    settings.setOffscreenPreRaster(true);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    settings.setSafeBrowsingEnabled(true);
                }
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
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
        try {
            forwardNotificationIntent(getIntent());
        } catch (Throwable ignored) {
            // Keep startup resilient if launch intent has unexpected extras
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        forwardNotificationIntent(intent);
    }

    private void forwardNotificationIntent(Intent intent) {
        if (intent == null || intent.getExtras() == null) return;
        try {
            Bundle extras = intent.getExtras();
            String type = extras.getString("type", extras.getString("category", ""));
            String conversationId = extras.getString("conversationId", extras.getString("conversation_id", ""));
            String announcementId = extras.getString("announcementId", extras.getString("announcement_id", ""));
            String callId = extras.getString("callId", extras.getString("call_id", ""));
            String pollId = extras.getString("pollId", extras.getString("poll_id", ""));
            String channelId = extras.getString("channelId", extras.getString("channel_id", ""));
            if ((type == null || type.isEmpty())
                    && (conversationId == null || conversationId.isEmpty())
                    && (announcementId == null || announcementId.isEmpty())
                    && (callId == null || callId.isEmpty())
                    && (pollId == null || pollId.isEmpty())) {
                return;
            }
            if (getBridge() != null && getBridge().getWebView() != null) {
                org.json.JSONObject json = new org.json.JSONObject();
                if (type != null && !type.isEmpty()) json.put("type", type);
                if (conversationId != null && !conversationId.isEmpty()) json.put("conversationId", conversationId);
                if (announcementId != null && !announcementId.isEmpty()) json.put("announcementId", announcementId);
                if (callId != null && !callId.isEmpty()) json.put("callId", callId);
                if (pollId != null && !pollId.isEmpty()) json.put("pollId", pollId);
                if (channelId != null && !channelId.isEmpty()) json.put("channelId", channelId);
                String callerId = extras.getString("callerId", "");
                if (callerId != null && !callerId.isEmpty()) json.put("callerId", callerId);
                String callType = extras.getString("callType", "");
                if (callType != null && !callType.isEmpty()) json.put("callType", callType);
                String idempKey = extras.getString("idempotencyKey", "");
                if (idempKey != null && !idempKey.isEmpty()) json.put("idempotencyKey", idempKey);

                final String payloadStr = json.toString();
                final WebView webView = getBridge().getWebView();
                webView.post(() -> {
                    try {
                        webView.evaluateJavascript(
                                "window.__FLICK_PENDING_NOTIF__=" + payloadStr + ";window.dispatchEvent(new CustomEvent('flick:notification-tap',{detail:" + payloadStr + "}));",
                                null
                        );
                    } catch (Throwable ignored) {
                    }
                });
            }
        } catch (Throwable ignored) {
            // Never crash on malformed notification extras
        }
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

            NotificationChannel announcementsChannel = new NotificationChannel(
                    "flick_announcements",
                    "Updates & Announcements",
                    NotificationManager.IMPORTANCE_HIGH
            );
            announcementsChannel.setDescription("Official FLICK CHAT new version and release announcements");
            announcementsChannel.enableVibration(true);
            manager.createNotificationChannel(announcementsChannel);

            NotificationChannel pollsChannel = new NotificationChannel(
                    "flick_polls",
                    "Polls & Votes",
                    NotificationManager.IMPORTANCE_HIGH
            );
            pollsChannel.setDescription("New polls in your servers, DMs, and official announcements");
            pollsChannel.enableLights(true);
            pollsChannel.setLightColor(Color.WHITE);
            pollsChannel.enableVibration(true);
            manager.createNotificationChannel(pollsChannel);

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
