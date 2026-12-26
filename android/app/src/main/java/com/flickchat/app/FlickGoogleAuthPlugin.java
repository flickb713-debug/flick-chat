package com.flickchat.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "FlickGoogleAuth")
public class FlickGoogleAuthPlugin extends Plugin {

    public static final String PRODUCTION_WEB_CLIENT_ID = "41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com";
    private final AtomicBoolean isAuthenticating = new AtomicBoolean(false);

    private String resolveWebClientId(PluginCall call) {
        String provided = call.getString("serverClientId");
        if (provided != null && !provided.trim().isEmpty() && !provided.contains("placeholder")) {
            return provided.trim();
        }
        Context context = getContext();
        if (context != null) {
            int resId = context.getResources().getIdentifier(
                    "default_web_client_id",
                    "string",
                    context.getPackageName()
            );
            if (resId != 0) {
                String fromRes = context.getString(resId);
                if (fromRes != null && !fromRes.trim().isEmpty() && !fromRes.contains("placeholder")) {
                    return fromRes.trim();
                }
            }
        }
        return PRODUCTION_WEB_CLIENT_ID;
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || context == null) {
            call.reject("Android activity unavailable for Google Sign-In.", "UNAVAILABLE");
            return;
        }

        if (!isAuthenticating.compareAndSet(false, true)) {
            call.reject("Google Sign-In is already in progress.", "IN_PROGRESS");
            return;
        }

        String clientId = resolveWebClientId(call);
        if (clientId == null || clientId.isEmpty()) {
            isAuthenticating.set(false);
            call.reject(
                    "Google OAuth Web Client ID is missing. Configure VITE_GOOGLE_WEB_CLIENT_ID (or android/app/google-services.json) for com.flickchat.app.",
                    "CONFIGURATION_ERROR"
            );
            return;
        }

        CredentialManager credentialManager = CredentialManager.create(context);
        Executor executor = ContextCompat.getMainExecutor(context);

        // Android Credential Manager forbids combining GetSignInWithGoogleOption with any other option.
        GetSignInWithGoogleOption explicitOption = new GetSignInWithGoogleOption.Builder(clientId).build();

        GetCredentialRequest primaryRequest = new GetCredentialRequest.Builder()
                .addCredentialOption(explicitOption)
                .build();

        credentialManager.getCredentialAsync(
                activity,
                primaryRequest,
                null,
                executor,
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(@NonNull GetCredentialResponse result) {
                        isAuthenticating.set(false);
                        handleCredentialResult(call, result.getCredential());
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        String rawMsg = e.getMessage() != null ? e.getMessage() : "";
                        String lowerMsg = rawMsg.toLowerCase();

                        if (isUserDismissedCancellation(e, lowerMsg)) {
                            isAuthenticating.set(false);
                            call.reject("Google sign-in was cancelled.", "CANCELLED");
                            return;
                        }

                        boolean isConfigError = lowerMsg.contains("developer_error") ||
                                lowerMsg.contains("developer console") ||
                                lowerMsg.contains("10:") ||
                                lowerMsg.contains("12500") ||
                                lowerMsg.contains("28444") ||
                                lowerMsg.contains("sha") ||
                                lowerMsg.contains("package_name") ||
                                lowerMsg.contains("client_id");

                        if (isConfigError) {
                            // Still try fallback GoogleIdOption once in case GetSignInWithGoogleOption is blocked on debug build
                            tryFallbackGoogleIdFlow(call, activity, context, credentialManager, executor, clientId, rawMsg);
                            return;
                        }

                        if (e instanceof NoCredentialException ||
                                e instanceof GetCredentialCancellationException ||
                                lowerMsg.contains("cannot be combined") ||
                                !lowerMsg.isEmpty()) {
                            tryFallbackGoogleIdFlow(call, activity, context, credentialManager, executor, clientId, rawMsg);
                            return;
                        }

                        isAuthenticating.set(false);
                        call.reject(formatCredentialError(e, clientId), mapCredentialErrorCode(e));
                    }
                }
        );
    }

    private void tryFallbackGoogleIdFlow(
            PluginCall call,
            Activity activity,
            Context context,
            CredentialManager credentialManager,
            Executor executor,
            String clientId,
            String primaryErrorMsg
    ) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
            isAuthenticating.set(false);
            call.reject("Android activity was closed before authentication finished.", "ACTIVITY_DESTROYED");
            return;
        }

        GetGoogleIdOption fallbackOption = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(clientId)
                .setAutoSelectEnabled(false)
                .build();

        GetCredentialRequest fallbackRequest = new GetCredentialRequest.Builder()
                .addCredentialOption(fallbackOption)
                .build();

        credentialManager.getCredentialAsync(
                activity,
                fallbackRequest,
                null,
                executor,
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(@NonNull GetCredentialResponse result) {
                        isAuthenticating.set(false);
                        handleCredentialResult(call, result.getCredential());
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        isAuthenticating.set(false);
                        String rawMsg = e.getMessage() != null ? e.getMessage() : "";
                        String lowerMsg = rawMsg.toLowerCase();
                        String combinedLower = (lowerMsg + " " + (primaryErrorMsg != null ? primaryErrorMsg.toLowerCase() : "")).trim();

                        boolean isConfigError = combinedLower.contains("developer_error") ||
                                combinedLower.contains("developer console") ||
                                combinedLower.contains("10:") ||
                                combinedLower.contains("12500") ||
                                combinedLower.contains("28444") ||
                                combinedLower.contains("sha") ||
                                combinedLower.contains("package_name") ||
                                combinedLower.contains("client_id");

                        if (isConfigError) {
                            call.reject(
                                    "Google Sign-In configuration error (Developer Error). Register this APK's SHA-1 / SHA-256 fingerprint in Firebase Console for package 'com.flickchat.app' (Web Client ID: " + clientId + "), or sign in with Email & Password.",
                                    "CONFIGURATION_ERROR"
                            );
                            return;
                        }

                        if (isUserDismissedCancellation(e, lowerMsg)) {
                            if (primaryErrorMsg != null && !primaryErrorMsg.trim().isEmpty() && !isGenericCancelText(primaryErrorMsg.toLowerCase())) {
                                call.reject("Google Sign-In failed: " + primaryErrorMsg.trim(), "FAILED");
                            } else {
                                call.reject("Google sign-in was cancelled.", "CANCELLED");
                            }
                            return;
                        }

                        if (e instanceof GetCredentialCancellationException) {
                            String detail = !rawMsg.trim().isEmpty()
                                    ? rawMsg.trim()
                                    : (primaryErrorMsg != null && !primaryErrorMsg.trim().isEmpty() ? primaryErrorMsg.trim() : "Play Services aborted Google sign-in");
                            call.reject(
                                    "Google Sign-In could not complete (" + detail + "). Try updating Google Play Services or sign in with Email & Password.",
                                    "FAILED"
                            );
                            return;
                        }

                        if (e instanceof NoCredentialException &&
                                primaryErrorMsg != null &&
                                !primaryErrorMsg.trim().isEmpty() &&
                                !isGenericCancelText(primaryErrorMsg.toLowerCase())) {
                            call.reject(
                                    "Google Sign-In failed (" + primaryErrorMsg.trim() + "). Try updating Google Play Services or sign in with Email & Password.",
                                    "FAILED"
                            );
                            return;
                        }

                        call.reject(formatCredentialError(e, clientId), mapCredentialErrorCode(e));
                    }
                }
        );
    }

    private boolean isGenericCancelText(String lowerMsg) {
        if (lowerMsg == null || lowerMsg.trim().isEmpty()) return true;
        return (lowerMsg.contains("cancel") || lowerMsg.contains("dismiss"))
                && !lowerMsg.contains("16:")
                && !lowerMsg.contains("28444")
                && !lowerMsg.contains("12500")
                && !lowerMsg.contains("10:")
                && !lowerMsg.contains("reauth")
                && !lowerMsg.contains("developer")
                && !lowerMsg.contains("blocked")
                && !lowerMsg.contains("sha")
                && !lowerMsg.contains("client")
                && !lowerMsg.contains("network")
                && !lowerMsg.contains("timeout")
                && !lowerMsg.contains("matching credential")
                && !lowerMsg.contains("cannot find");
    }

    private boolean isUserDismissedCancellation(GetCredentialException e, String lowerMsg) {
        if (!(e instanceof GetCredentialCancellationException)) {
            return false;
        }
        return isGenericCancelText(lowerMsg);
    }

    private void handleCredentialResult(PluginCall call, Credential credential) {
        isAuthenticating.set(false);
        if (credential instanceof CustomCredential) {
            CustomCredential customCredential = (CustomCredential) credential;
            if (GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(customCredential.getType())) {
                try {
                    GoogleIdTokenCredential googleCred = GoogleIdTokenCredential.createFrom(customCredential.getData());
                    String idToken = googleCred.getIdToken();
                    if (idToken == null || idToken.trim().isEmpty()) {
                        call.reject("Google returned an empty ID token.", "NO_TOKEN");
                        return;
                    }
                    JSObject ret = new JSObject();
                    ret.put("idToken", idToken);
                    ret.put("email", googleCred.getId());
                    if (googleCred.getDisplayName() != null) {
                        ret.put("displayName", googleCred.getDisplayName());
                    }
                    if (googleCred.getProfilePictureUri() != null) {
                        ret.put("photoUrl", googleCred.getProfilePictureUri().toString());
                    }
                    call.resolve(ret);
                    return;
                } catch (Exception e) {
                    call.reject("Unable to parse Google ID token response: " + e.getMessage(), "PARSE_ERROR");
                    return;
                }
            }
        }
        call.reject("Unsupported Google credential returned by Android.", "UNSUPPORTED_CREDENTIAL");
    }

    @PluginMethod
    public void openExternalAuthUrl(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing authentication URL.", "INVALID_URL");
            return;
        }
        try {
            android.net.Uri uri = android.net.Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (!"https".equalsIgnoreCase(scheme) || host == null) {
                call.reject("Only HTTPS authentication URLs are allowed.", "INVALID_URL");
                return;
            }
            String lowerHost = host.toLowerCase();
            boolean allowedHost = lowerHost.equals("flick-chat.ethiodeploy.app") ||
                    lowerHost.endsWith(".ethiodeploy.app");
            if (!allowedHost) {
                call.reject("Untrusted authentication host.", "INVALID_HOST");
                return;
            }
            Activity activity = getActivity();
            Context ctx = activity != null ? activity : getContext();
            if (ctx == null) {
                call.reject("Android context unavailable.", "UNAVAILABLE");
                return;
            }
            try {
                // Launch inside the FLICK CHAT task using a dark-themed Chrome Custom Tab
                // so Google Sign-In/Sign-Up feels in-app while still sharing Chrome accounts.
                int darkBg = Color.parseColor("#050505");
                CustomTabColorSchemeParams darkParams = new CustomTabColorSchemeParams.Builder()
                        .setToolbarColor(darkBg)
                        .setNavigationBarColor(darkBg)
                        .setSecondaryToolbarColor(darkBg)
                        .build();
                CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                        .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
                        .setDefaultColorSchemeParams(darkParams)
                        .setShowTitle(false)
                        .setUrlBarHidingEnabled(true)
                        .build();
                if (activity == null) {
                    customTabsIntent.intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                customTabsIntent.launchUrl(ctx, uri);
            } catch (Exception ignored) {
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW, uri);
                intent.addCategory(android.content.Intent.CATEGORY_BROWSABLE);
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to open in-app sign-in browser: " + e.getMessage(), "OPEN_FAILED");
        }
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        isAuthenticating.set(false);
        Context context = getContext();
        if (context == null) {
            call.resolve();
            return;
        }
        CredentialManager credentialManager = CredentialManager.create(context);
        Executor executor = ContextCompat.getMainExecutor(context);
        ClearCredentialStateRequest clearReq = new ClearCredentialStateRequest();
        credentialManager.clearCredentialStateAsync(
                clearReq,
                null,
                executor,
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override
                    public void onResult(Void unused) {
                        call.resolve();
                    }

                    @Override
                    public void onError(@NonNull ClearCredentialException e) {
                        call.resolve();
                    }
                }
        );
    }

    private String mapCredentialErrorCode(GetCredentialException e) {
        if (e instanceof NoCredentialException) {
            return "NO_CREDENTIAL";
        }
        String msg = e.getMessage() != null ? e.getMessage().toLowerCase() : "";
        if (msg.contains("developer_error") || msg.contains("sha") || msg.contains("client") || msg.contains("10:") || msg.contains("12500")) {
            return "CONFIGURATION_ERROR";
        }
        if (msg.contains("network") || msg.contains("timeout") || msg.contains("connection") || msg.contains("7:")) {
            return "NETWORK_ERROR";
        }
        return "FAILED";
    }

    private String formatCredentialError(GetCredentialException e, String clientId) {
        if (e instanceof NoCredentialException) {
            return "No eligible Google account available on this device, or Google Sign-In is not enabled in Firebase Console.";
        }
        String msg = e.getMessage();
        if (msg != null && !msg.trim().isEmpty()) {
            return msg;
        }
        return "Native Android Google Sign-In failed.";
    }
}

