-keep class com.gravitycompile.gravixrtc.** { *; }
-keep class org.webrtc.audio.WebRtcAudioTrackHelper { *; }
# --- Gravix native audio (voice effects, noise suppression, room music, mic release) ---
# JNI-bound classes: the native method names are fixed in libgxns / libgxfx / libgxns_dfn.
-keep class com.gravitycompile.gravixrtc.processing.GxNsNative { native <methods>; }
-keep class com.gravitycompile.gravixrtc.processing.GxVoiceFx { native <methods>; }
-keep class com.gravitycompile.gravixrtc.processing.GxNsStudio { native <methods>; *; }
-keepclasseswithmembernames class com.gravitycompile.gravixrtc.** { native <methods>; }
# Private WebRTC (org.jitsi:webrtc 155.0.1) members reached by reflection (GxRecorderSeam,
# GxCaptureSwitcher, WebRtcAudioTrackHelper). Pinned by WebRtcReflectionContractTest.
-keepclassmembers class org.webrtc.audio.WebRtcAudioRecord {
  private android.media.AudioRecord audioRecord;
  private org.webrtc.audio.WebRtcAudioRecord$AudioRecordThread audioThread;
  private final int audioSource;
  private final boolean isAcousticEchoCancelerSupported;
  private final boolean isNoiseSuppressorSupported;
  private final org.webrtc.audio.WebRtcAudioEffects effects;
}
-keepclassmembers class org.webrtc.audio.WebRtcAudioEffects {
  public void enable(int);
  public void release();
}
-keepclassmembers class org.webrtc.audio.JavaAudioDeviceModule {
  private final org.webrtc.audio.WebRtcAudioRecord audioInput;
  private final org.webrtc.audio.WebRtcAudioTrack audioOutput;
}
-keepclassmembers class org.webrtc.audio.WebRtcAudioTrack {
  private final android.media.AudioAttributes audioAttributes;
}
