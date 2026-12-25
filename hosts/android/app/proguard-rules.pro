# Native modules are looked up by Lynx at runtime.
-keep class androidx.startup.AppInitializer { public static *** getInstance(android.content.Context); public *** initializeComponent(java.lang.Class); }
-keep class androidx.emoji2.text.EmojiCompatInitializer { public <init>(); public *; }
-keep class org.mizar.playground.MizarRuntimeModule { *; }
-keep class org.mizar.playground.MizarRustImage { *; }
-keep class org.mizar.playground.MizarRustSvga { *; }
-keep class org.mizar.playground.MizarRustFile { *; }
-keepclasseswithmembernames class org.mizar.playground.MizarDeviceFragment {
    native <methods>;
}
# Lynx 4.2.0: pre-focus IME cleanup accesses this private SDK pair only.
-keepclassmembers class com.lynx.tasm.behavior.KeyboardEvent {
    com.lynx.tasm.behavior.KeyboardEvent$KeyboardAvoidingContext mKeyboardAvoidingContext;
}
-keepclassmembers class com.lynx.tasm.behavior.KeyboardEvent$KeyboardAvoidingContext {
    void stop();
}
-keepclasseswithmembers class * {
    @com.lynx.jsbridge.LynxMethod <methods>;
}
