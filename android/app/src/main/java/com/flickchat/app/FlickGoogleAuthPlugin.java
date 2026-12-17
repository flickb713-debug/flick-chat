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
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException;
import java.util.concurrent.Executor;

@CapacitorPlugin(name = "FlickGoogleAuth")
public class FlickGoogleAuthPlugin extends Plugin {

    private String resolveWebClientId(PluginCall call) {
        String provided = call.getString("serverClientId");
        if (provided != null && !provided.trim().isEmpty()) {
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
                if (fromRes != null && !fromRes.trim().isEmpty()) {
                    return fromRes.trim();
                }
            }
        }
        return null;
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {
            call.reject("Android activity unavailable for Google Sign-In.", "UNAVAILABLE");
            return;
        }

        String clientId = resolveWebClientId(call);
        if (clientId == null || clientId.isEmpty()) {
            call.reject(
                    "Google OAuth Web Client ID is missing. Configure VITE_GOOGLE_WEB_CLIENT_ID (or android/app/google-services.json) for com.flickchat.app.",
                    "CONFIGURATION_ERROR"
            );
            return;
        }

        CredentialManager credentialManager = CredentialManager.create(context);
        Executor executor = ContextCompat.getMainExecutor(context);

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
                        handleCredentialResult(call, result.getCredential());
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("Google sign-in was cancelled.", "CANCELLED");
                            return;
                        }
                        if (e instanceof NoCredentialException) {
                            tryFallbackGoogleIdFlow(call, activity, context, credentialManager, executor, clientId);
                            return;
                        }
                        call.reject(formatCredentialError(e), mapCredentialErrorCode(e));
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
                        handleCredentialResult(call, result.getCredential());
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("Google sign-in was cancelled.", "CANCELLED");
                            return;
                        }
                        call.reject(formatCredentialError(e), mapCredentialErrorCode(e));
                    }
                }
        );
    }

    private void handleCredentialResult(PluginCall call, Credential credential) {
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
                } catch (GoogleIdTokenParsingException e) {
                    call.reject("Unable to parse Google ID token response.", "PARSE_ERROR");
                    return;
                }
            }
        }
        call.reject("Unsupported Google credential returned by Android.", "UNSUPPORTED_CREDENTIAL");
    }

    @PluginMethod
    public void signOut(PluginCall call) {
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
        if (msg.contains("developer_error") || msg.contains("sha") || msg.contains("client") || msg.contains("10:")) {
            return "CONFIGURATION_ERROR";
        }
        return "FAILED";
    }

    private String formatCredentialError(GetCredentialException e) {
        if (e instanceof NoCredentialException) {
            return "No Google account available on this device, or SHA-1/Web Client ID is not configured for com.flickchat.app in Firebase.";
        }
        String msg = e.getMessage();
        if (msg != null && !msg.trim().isEmpty()) {
            return msg;
        }
        return "Native Android Google Sign-In failed.";
    }
}
