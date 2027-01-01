# Add project specific ProGuard rules here.
# Keep reflection metadata required by Capacitor plugins, Credential Manager, and R8 release builds.

-keepattributes Signature,InnerClasses,EnclosingMethod,*Annotation*
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keep @interface com.getcapacitor.** { *; }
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

# Keep Unity Ads SDK & Services classes for Capacitor UnityAdsPlugin
-keep class com.unity3d.ads.** { *; }
-keep class com.unity3d.services.** { *; }
-keepclassmembers class * implements com.unity3d.ads.IUnityAdsInitializationListener { *; }
-keepclassmembers class * implements com.unity3d.ads.IUnityAdsLoadListener { *; }
-keepclassmembers class * implements com.unity3d.ads.IUnityAdsShowListener { *; }
-dontwarn com.unity3d.ads.**
-dontwarn com.unity3d.services.**
