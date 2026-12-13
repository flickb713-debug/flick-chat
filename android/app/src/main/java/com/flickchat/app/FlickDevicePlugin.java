package com.flickchat.app;

import android.app.ActivityManager;
import android.content.Context;
import android.media.AudioManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FlickDevice")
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
    public void configureVoiceAudio(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        AudioManager audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            audioManager.setMode(active ? AudioManager.MODE_IN_COMMUNICATION : AudioManager.MODE_NORMAL);
            audioManager.setSpeakerphoneOn(active);
        }
        JSObject ret = new JSObject();
        ret.put("voiceModeActive", active);
        call.resolve(ret);
    }
}
