# Add project specific ProGuard rules here.
# Keep reflection metadata required by Capacitor plugins, Credential Manager, and R8 release builds.

-keepattributes Signature,InnerClasses,EnclosingMethod
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keep class com.flickchat.app.**Plugin { *; }
-keepclassmembers class com.flickchat.app.**Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    <init>(...);
}
-keep class com.flickchat.app.ScreenShareService { *; }
-keep class com.flickchat.app.ScreenShareManager { *; }

# Keep AndroidX Credential Manager & Google Identity classes used by FlickGoogleAuthPlugin
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-dontwarn androidx.credentials.**
