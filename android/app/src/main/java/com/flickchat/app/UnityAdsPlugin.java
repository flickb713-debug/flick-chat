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
import java.util.concurrent.atomic.AtomicBoolean;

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

    private String resolveGameId(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return ANDROID_GAME_ID;
        }
        return raw.trim();
    }

    private String resolvePlacementId(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return REWARDED_PLACEMENT_ID;
        }
        return raw.trim();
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
        String gameId = resolveGameId(call.getString("gameId", ANDROID_GAME_ID));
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

        Context ctx = getContext();
        Activity activity = getActivity();
        if (ctx == null) {
            call.reject("Android context unavailable.", "CONTEXT_UNAVAILABLE");
            return;
        }

        isInitializing = true;
        final AtomicBoolean settled = new AtomicBoolean(false);
        Runnable startInit = () -> {
            try {
                UnityAds.initialize(ctx.getApplicationContext(), gameId, testMode, new IUnityAdsInitializationListener() {
                    @Override
                    public void onInitializationComplete() {
                        isInitializing = false;
                        if (!settled.compareAndSet(false, true)) return;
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
                        if (!settled.compareAndSet(false, true)) return;
                        String code = error != null ? error.name() : "INIT_FAILED";
                        JSObject evt = new JSObject();
                        evt.put("code", code);
                        evt.put("message", message != null ? message : "Unity Ads initialization failed.");
                        notifyListeners("onInitializationFailed", evt);
                        call.reject(message != null ? message : "Unity Ads initialization failed.", code);
                    }
                });
            } catch (Throwable err) {
                isInitializing = false;
                if (!settled.compareAndSet(false, true)) return;
                call.reject(err.getMessage() != null ? err.getMessage() : "Unity Ads initialization failed.", "INIT_EXCEPTION");
            }
        };

        if (activity != null) {
            activity.runOnUiThread(startInit);
        } else {
            startInit.run();
        }
    }

    @PluginMethod
    public void loadRewarded(PluginCall call) {
        String placementId = resolvePlacementId(call.getString("placementId", REWARDED_PLACEMENT_ID));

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
        final AtomicBoolean settled = new AtomicBoolean(false);
        Activity activity = getActivity();

        Runnable startLoad = () -> {
            try {
                UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
                    @Override
                    public void onUnityAdsAdLoaded(String loadedPlacementId) {
                        isLoadingRewarded = false;
                        isRewardedLoaded = true;
                        if (!settled.compareAndSet(false, true)) return;
                        JSObject ret = new JSObject();
                        ret.put("loaded", true);
                        ret.put("placementId", resolvePlacementId(loadedPlacementId));
                        notifyListeners("onAdLoaded", ret);
                        call.resolve(ret);
                    }

                    @Override
                    public void onUnityAdsFailedToLoad(String failedPlacementId, UnityAds.UnityAdsLoadError error, String message) {
                        isLoadingRewarded = false;
                        isRewardedLoaded = false;
                        if (!settled.compareAndSet(false, true)) return;
                        String code = error != null ? error.name() : "LOAD_FAILED";
                        JSObject evt = new JSObject();
                        evt.put("placementId", resolvePlacementId(failedPlacementId));
                        evt.put("code", code);
                        evt.put("message", message);
                        notifyListeners("onAdLoadFailed", evt);
                        call.reject(message != null ? message : "No rewarded video available right now.", code);
                    }
                });
            } catch (Throwable err) {
                isLoadingRewarded = false;
                isRewardedLoaded = false;
                if (!settled.compareAndSet(false, true)) return;
                call.reject(err.getMessage() != null ? err.getMessage() : "Unable to load rewarded video.", "LOAD_EXCEPTION");
            }
        };

        if (activity != null) {
            activity.runOnUiThread(startLoad);
        } else {
            startLoad.run();
        }
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placementId = resolvePlacementId(call.getString("placementId", REWARDED_PLACEMENT_ID));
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
        final AtomicBoolean settled = new AtomicBoolean(false);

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
                        if (!settled.compareAndSet(false, true)) return;
                        String code = error != null ? error.name() : "SHOW_FAILED";
                        JSObject evt = new JSObject();
                        evt.put("placementId", resolvePlacementId(failedPlacementId));
                        evt.put("code", code);
                        evt.put("message", message);
                        notifyListeners("onAdShowFailed", evt);
                        call.reject(message != null ? message : "Unable to display rewarded video.", code);
                    }

                    @Override
                    public void onUnityAdsShowStart(String startedPlacementId) {
                        JSObject evt = new JSObject();
                        evt.put("placementId", resolvePlacementId(startedPlacementId));
                        evt.put("supportsPause", false);
                        notifyListeners("onAdStarted", evt);
                    }

                    @Override
                    public void onUnityAdsShowClick(String clickedPlacementId) {
                        JSObject evt = new JSObject();
                        evt.put("placementId", resolvePlacementId(clickedPlacementId));
                        notifyListeners("onAdClicked", evt);
                    }

                    @Override
                    public void onUnityAdsShowComplete(String completedPlacementId, UnityAds.UnityAdsShowCompletionState state) {
                        isShowingRewarded = false;
                        if (!settled.compareAndSet(false, true)) return;
                        boolean completed = state == UnityAds.UnityAdsShowCompletionState.COMPLETED;
                        String stateStr = state != null ? state.name() : "UNKNOWN";

                        JSObject ret = new JSObject();
                        ret.put("placementId", resolvePlacementId(completedPlacementId));
                        ret.put("completionState", stateStr);
                        ret.put("completed", completed);
                        ret.put("rewardEligible", completed);
                        notifyListeners("onAdCompleted", ret);
                        call.resolve(ret);
                    }
                });
            } catch (Throwable err) {
                isShowingRewarded = false;
                if (!settled.compareAndSet(false, true)) return;
                call.reject(err.getMessage() != null ? err.getMessage() : "Unexpected Unity Ads error.", "SHOW_EXCEPTION");
            }
        });
    }
}
