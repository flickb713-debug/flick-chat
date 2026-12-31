package com.flickchat.app;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.media.AudioManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "FlickDevice",
    permissions = {
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera"),
        @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone")
    }
)
public class FlickDevicePlugin extends Plugin {

    @PluginMethod
    public void getDeviceTier(PluginCall call) {
        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo memInfo = new ActivityManager.MemoryInfo();
        long totalMb = 4096L;
        boolean lowRam = false;

        if (am != null) {
            am.getMemoryInfo(memInfo);
            totalMb = memInfo.totalMem / (1024L * 1024L);
            lowRam = am.isLowRamDevice() || totalMb <= 4200L;
        }

        JSObject ret = new JSObject();
        ret.put("totalMemoryMb", totalMb);
        ret.put("isLowRamTier", lowRam);
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureCallPermissions(PluginCall call) {
        boolean needCamera = Boolean.TRUE.equals(call.getBoolean("camera", false));
        boolean needMicrophone = !Boolean.FALSE.equals(call.getBoolean("microphone", true));

        List<String> aliasesToRequest = new ArrayList<>();
        if (needMicrophone && getPermissionState("microphone") != PermissionState.GRANTED) {
            aliasesToRequest.add("microphone");
        }
        if (needCamera && getPermissionState("camera") != PermissionState.GRANTED) {
            aliasesToRequest.add("camera");
        }

        if (aliasesToRequest.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("camera", getPermissionState("camera") == PermissionState.GRANTED ? "granted" : "prompt");
            ret.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED ? "granted" : "prompt");
            call.resolve(ret);
            return;
        }

        requestPermissionForAliases(
            aliasesToRequest.toArray(new String[0]),
            call,
            "callPermissionsCallback"
        );
    }

    @PermissionCallback
    private void callPermissionsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("camera", getPermissionState("camera") == PermissionState.GRANTED ? "granted" : "denied");
        ret.put("microphone", getPermissionState("microphone") == PermissionState.GRANTED ? "granted" : "denied");
        call.resolve(ret);
    }

    @PluginMethod
    public void configureVoiceAudio(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        boolean speaker = !Boolean.FALSE.equals(call.getBoolean("speaker", true));
        AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            audioManager.setMode(active ? AudioManager.MODE_IN_COMMUNICATION : AudioManager.MODE_NORMAL);
            audioManager.setSpeakerphoneOn(active && speaker);
        }
        JSObject ret = new JSObject();
        ret.put("voiceModeActive", active);
        ret.put("speakerphoneOn", active && speaker);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject ret = new JSObject();
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        ret.put("packageName", pkg);
        ret.put("versionName", BuildConfig.VERSION_NAME);
        ret.put("versionCode", BuildConfig.VERSION_CODE);
        ret.put("buildTimestamp", BuildConfig.BUILD_TIMESTAMP);
        ret.put("gitCommitSha", BuildConfig.GIT_COMMIT_SHA);
        ret.put("buildId", BuildConfig.BUILD_ID);
        ret.put("buildNumber", BuildConfig.BUILD_NUMBER);
        ret.put("isDebuggable", BuildConfig.DEBUG);
        ret.put("signingCertSha256", readSigningCertSha256(ctx, pkg));
        call.resolve(ret);
    }

    private String readSigningCertSha256(Context ctx, String packageName) {
        try {
            android.content.pm.PackageManager pm = ctx.getPackageManager();
            android.content.pm.Signature[] sigs = null;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                android.content.pm.PackageInfo info = pm.getPackageInfo(
                    packageName,
                    android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES
                );
                if (info.signingInfo != null) {
                    sigs = info.signingInfo.hasMultipleSigners()
                        ? info.signingInfo.getApkContentsSigners()
                        : info.signingInfo.getSigningCertificateHistory();
                }
            } else {
                android.content.pm.PackageInfo info = pm.getPackageInfo(
                    packageName,
                    android.content.pm.PackageManager.GET_SIGNATURES
                );
                sigs = info.signatures;
            }
            if (sigs == null || sigs.length == 0) return "";
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(java.util.Locale.US, "%02X", b));
            }
            return sb.toString();
        } catch (Throwable ignored) {
            return "";
        }
    }
}
