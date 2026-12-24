package com.flickchat.app;

import android.app.Activity;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.unity3d.ads.IUnityAdsInitializationListener;
import com.unity3d.ads.IUnityAdsLoadListener;
import com.unity3d.ads.IUnityAdsShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.ads.UnityAdsLoadOptions;
import com.unity3d.ads.UnityAdsShowOptions;
import com.unity3d.ads.metadata.PlayerMetaData;

@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {

    public static final String ANDROID_GAME_ID = "800554800";
    public static final String REWARDED_PLACEMENT_ID = "BP_Rewarded_Android";
    public static final String INTERSTITIAL_PLACEMENT_ID = "BP_Interstitial_Android";
    public static final String BANNER_PLACEMENT_ID = "BP_Banner_Android";
    public static final String ORG_CORE_ID = "18968577091386";

    private volatile boolean isInitializing = false;
    private volatile boolean isLoadingRewarded = false;
    private volatile boolean isShowingRewarded = false;
    private volatile boolean isRewardedLoaded = false;
    private volatile boolean activeTestMode = true;

    private boolean isNetworkAvailable() {
        Context ctx = getContext();
        if (ctx == null) return false;
        ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        Network activeNetwork = cm.getActiveNetwork();
        if (activeNetwork == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(activeNetwork);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", UnityAds.isSupported());
        ret.put("supportsPause", false);
        ret.put("initialized", UnityAds.isInitialized());
        ret.put("isInitializing", isInitializing);
        ret.put("isLoading", isLoadingRewarded);
        ret.put("isShowing", isShowingRewarded);
        ret.put("isLoaded", isRewardedLoaded);
        ret.put("isOnline", isNetworkAvailable());
        ret.put("testMode", activeTestMode);
        ret.put("gameId", ANDROID_GAME_ID);
        ret.put("rewardedPlacementId", REWARDED_PLACEMENT_ID);
        ret.put("orgCoreId", ORG_CORE_ID);
        call.resolve(ret);
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        String gameId = call.getString("gameId", ANDROID_GAME_ID);
        boolean testMode = Boolean.TRUE.equals(call.getBoolean("testMode", true));
        activeTestMode = testMode;

        if (!UnityAds.isSupported()) {
            call.reject("Unity Ads is not supported on this Android device.", "UNSUPPORTED_DEVICE");
            return;
        }

        if (!isNetworkAvailable()) {
            call.reject("Internet connection required to initialize Unity Ads.", "OFFLINE");
            return;
        }

        if (UnityAds.isInitialized()) {
            JSObject ret = new JSObject();
            ret.put("initialized", true);
            ret.put("gameId", gameId);
            ret.put("testMode", testMode);
            call.resolve(ret);
            return;
        }

        if (isInitializing) {
            call.reject("Unity Ads initialization is already in progress.", "INIT_IN_PROGRESS");
            return;
        }

        isInitializing = true;
        Context ctx = getContext();
        if (ctx == null) {
            isInitializing = false;
            call.reject("Android context unavailable.", "CONTEXT_UNAVAILABLE");
            return;
        }

        UnityAds.initialize(ctx, gameId, testMode, new IUnityAdsInitializationListener() {
            @Override
            public void onInitializationComplete() {
                isInitializing = false;
                JSObject evt = new JSObject();
                evt.put("initialized", true);
                evt.put("gameId", gameId);
                evt.put("testMode", testMode);
                notifyListeners("onInitialized", evt);
                call.resolve(evt);
            }

            @Override
            public void onInitializationFailed(UnityAds.UnityAdsInitializationError error, String message) {
                isInitializing = false;
                String code = error != null ? error.name() : "INIT_FAILED";
                call.reject(message != null ? message : "Unity Ads initialization failed.", code);
            }
        });
    }

    @PluginMethod
    public void loadRewarded(PluginCall call) {
        String placementId = call.getString("placementId", REWARDED_PLACEMENT_ID);

        if (!UnityAds.isInitialized()) {
            call.reject("Unity Ads SDK must be initialized before loading ads.", "NOT_INITIALIZED");
            return;
        }

        if (!isNetworkAvailable()) {
            call.reject("Offline: connect to the internet to load a rewarded video.", "OFFLINE");
            return;
        }

        if (isLoadingRewarded) {
            call.reject("A rewarded ad load request is already in progress.", "LOAD_IN_PROGRESS");
            return;
        }

        if (isShowingRewarded) {
            call.reject("Cannot load a new ad while another rewarded ad is active.", "SHOW_IN_PROGRESS");
            return;
        }

        isLoadingRewarded = true;
        isRewardedLoaded = false;

        UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedPlacementId) {
                isLoadingRewarded = false;
                isRewardedLoaded = true;
                JSObject ret = new JSObject();
                ret.put("loaded", true);
                ret.put("placementId", loadedPlacementId);
                notifyListeners("onAdLoaded", ret);
                call.resolve(ret);
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedPlacementId, UnityAds.UnityAdsLoadError error, String message) {
                isLoadingRewarded = false;
                isRewardedLoaded = false;
                String code = error != null ? error.name() : "LOAD_FAILED";
                JSObject evt = new JSObject();
                evt.put("placementId", failedPlacementId);
                evt.put("code", code);
                evt.put("message", message);
                notifyListeners("onAdLoadFailed", evt);
                call.reject(message != null ? message : "No rewarded video available right now.", code);
            }
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placementId = call.getString("placementId", REWARDED_PLACEMENT_ID);
        String sessionId = call.getString("sessionId", "");

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Android activity unavailable to present rewarded ad.", "ACTIVITY_UNAVAILABLE");
            return;
        }

        if (!UnityAds.isInitialized()) {
            call.reject("Unity Ads is not initialized.", "NOT_INITIALIZED");
            return;
        }

        if (!isNetworkAvailable()) {
            call.reject("Offline: connect to the internet to watch rewarded videos.", "OFFLINE");
            return;
        }

        if (isShowingRewarded) {
            call.reject("A rewarded advertisement is already playing.", "SHOW_IN_PROGRESS");
            return;
        }

        if (!isRewardedLoaded) {
            call.reject("Rewarded ad is not loaded yet.", "AD_NOT_READY");
            return;
        }

        isShowingRewarded = true;
        isRewardedLoaded = false;

        activity.runOnUiThread(() -> {
            try {
                if (sessionId != null && !sessionId.isEmpty()) {
                    PlayerMetaData playerMetaData = new PlayerMetaData(activity.getApplicationContext());
                    playerMetaData.setServerId(sessionId);
                    playerMetaData.commit();
                }

                UnityAdsShowOptions showOptions = new UnityAdsShowOptions();
                UnityAds.show(activity, placementId, showOptions, new IUnityAdsShowListener() {
                    @Override
                    public void onUnityAdsShowFailure(String failedPlacementId, UnityAds.UnityAdsShowError error, String message) {
                        isShowingRewarded = false;
                        String code = error != null ? error.name() : "SHOW_FAILED";
                        JSObject evt = new JSObject();
                        evt.put("placementId", failedPlacementId);
                        evt.put("code", code);
                        evt.put("message", message);
                        notifyListeners("onAdShowFailed", evt);
                        call.reject(message != null ? message : "Unable to display rewarded video.", code);
                    }

                    @Override
                    public void onUnityAdsShowStart(String startedPlacementId) {
                        JSObject evt = new JSObject();
                        evt.put("placementId", startedPlacementId);
                        evt.put("supportsPause", false);
                        notifyListeners("onAdStarted", evt);
                    }

                    @Override
                    public void onUnityAdsShowClick(String clickedPlacementId) {
                        JSObject evt = new JSObject();
                        evt.put("placementId", clickedPlacementId);
                        notifyListeners("onAdClicked", evt);
                    }

                    @Override
                    public void onUnityAdsShowComplete(String completedPlacementId, UnityAds.UnityAdsShowCompletionState state) {
                        isShowingRewarded = false;
                        boolean completed = state == UnityAds.UnityAdsShowCompletionState.COMPLETED;
                        String stateStr = state != null ? state.name() : "UNKNOWN";

                        JSObject ret = new JSObject();
                        ret.put("placementId", completedPlacementId);
                        ret.put("completionState", stateStr);
                        ret.put("completed", completed);
                        ret.put("rewardEligible", completed);
                        notifyListeners("onAdCompleted", ret);
                        call.resolve(ret);
                    }
                });
            } catch (Throwable err) {
                isShowingRewarded = false;
                call.reject(err.getMessage() != null ? err.getMessage() : "Unexpected Unity Ads error.", "SHOW_EXCEPTION");
            }
        });
    }
}
