package com.flickchat.app;

import android.os.Bundle;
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
    }
}
