-keep class com.gravitycompile.gravixrtc.** { *; }
-keep class org.webrtc.audio.WebRtcAudioTrackHelper { *; }
# --- Gravix native audio (voice effects, noise suppression, room music, mic release) ---
# JNI-bound classes: the native method names are fixed in libgxns / libgxfx / libgxns_dfn.
-keep class com.gravitycompile.gravixrtc.processing.GxNsNative { native <methods>; }
-keep class com.gravitycompile.gravixrtc.processing.GxVoiceFx { native <methods>; }
-keep class com.gravitycompile.gravixrtc.processing.GxNsStudio { native <methods>; *; }
-keepclasseswithmembernames class com.gravitycompile.gravixrtc.** { native <methods>; }
# WebRTC members (org.jitsi:webrtc 155.0.1 or io.github.webrtc-sdk 150.7871: access and
# final differ between the two, so no modifiers here)  reached by reflection (GxRecorderSeam,
# GxCaptureSwitcher, WebRtcAudioTrackHelper). Pinned by WebRtcReflectionContractTest.
-keepclassmembers class org.webrtc.audio.WebRtcAudioRecord {
  android.media.AudioRecord audioRecord;
  org.webrtc.audio.WebRtcAudioRecord$AudioRecordThread audioThread;
  int audioSource;
  boolean isAcousticEchoCancelerSupported;
  boolean isNoiseSuppressorSupported;
  org.webrtc.audio.WebRtcAudioEffects effects;
}
-keepclassmembers class org.webrtc.audio.WebRtcAudioEffects {
  void enable(int);
  void release();
}
-keepclassmembers class org.webrtc.audio.JavaAudioDeviceModule {
  org.webrtc.audio.WebRtcAudioRecord audioInput;
  org.webrtc.audio.WebRtcAudioTrack audioOutput;
}
-keepclassmembers class org.webrtc.audio.WebRtcAudioTrack {
  android.media.AudioAttributes audioAttributes;
  # recordable room audio (0.6.3): WebRtcAudioTrackHelper.switchPlayoutAttributes
  android.media.AudioTrack audioTrack;
  org.webrtc.audio.WebRtcAudioTrack$AudioTrackThread audioThread;
}
# libwebrtc simulcast encoder (webrtc-sdk): JNI looks these up by name.
-keep class org.webrtc.SimulcastVideoEncoder { *; }
-keep class org.webrtc.SimulcastVideoEncoderFactory { *; }
