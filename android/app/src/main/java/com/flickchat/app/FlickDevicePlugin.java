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
}
