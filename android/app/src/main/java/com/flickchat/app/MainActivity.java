package com.flickchat.app;

import android.graphics.Color;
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
