package com.flickchat.app;

import android.app.Activity;
import android.content.Context;
import androidx.annotation.NonNull;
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

                        boolean isConfigError = lowerMsg.contains("developer_error") ||
                                lowerMsg.contains("10:") ||
                                lowerMsg.contains("12500") ||
                                lowerMsg.contains("sha") ||
                                lowerMsg.contains("package_name") ||
                                lowerMsg.contains("client_id");

                        if (e instanceof NoCredentialException || lowerMsg.contains("cannot be combined")) {
                            tryFallbackGoogleIdFlow(call, activity, context, credentialManager, executor, clientId);
                            return;
                        }

                        isAuthenticating.set(false);

                        if (isConfigError) {
                            call.reject(
                                    "Google Sign-In configuration error (Developer Error 10). Ensure your signing SHA-1 / SHA-256 fingerprint is registered in Firebase Console for package 'com.flickchat.app' and Web Client ID: " + clientId,
                                    "CONFIGURATION_ERROR"
                            );
                            return;
                        }

                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("Google sign-in was cancelled.", "CANCELLED");
                            return;
                        }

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
            String clientId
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

                        boolean isConfigError = lowerMsg.contains("developer_error") ||
                                lowerMsg.contains("10:") ||
                                lowerMsg.contains("12500") ||
                                lowerMsg.contains("sha") ||
                                lowerMsg.contains("package_name") ||
                                lowerMsg.contains("client_id");

                        if (isConfigError) {
                            call.reject(
                                    "Google Sign-In configuration error (Developer Error 10). Ensure your signing SHA-1 / SHA-256 fingerprint is registered in Firebase Console for package 'com.flickchat.app' and Web Client ID: " + clientId,
                                    "CONFIGURATION_ERROR"
                            );
                            return;
                        }

                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("Google sign-in was cancelled.", "CANCELLED");
                            return;
                        }

                        call.reject(formatCredentialError(e, clientId), mapCredentialErrorCode(e));
                    }
                }
        );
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

