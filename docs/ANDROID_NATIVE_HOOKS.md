# Android native audio/video hooks: Flutter SDK vs React Native

Status: the React Native SDK's Android port of the Flutter SDK's native
features (reference: Flutter `gravix_rtc` 0.12.2 = `5c4d44c`).
Date: 2026-11-30; rebased on react-native-webrtc 155 on 2026-12-01.

## 1. What the Flutter SDK hooks into

| Feature | Flutter hook (0.12.2) | Where |
|---|---|---|
| Noise suppression (levels off/standard/studio/auto) | flutter_webrtc `AudioProcessingController.capturePostProcessing` = an `ExternalAudioProcessingFactory` capture post-processor (after WebRTC's AEC) | `rtc/GxNoiseProcessor.kt` (`installOn`) |
| Voice effects (35 presets + none) | Same post-processor, called after NS inside `GxNoiseProcessor.process` | `rtc/GxVoiceFx.kt` |
| Room music mixed into the mic | `JavaAudioDeviceModule.AudioBufferCallback` on `WebRtcAudioRecord`, installed by **reflection** into the private final field `audioBufferCallback` of the ADM flutter_webrtc built; post-effect route through the APM post-processor | `music/MusicMixerPlugin.kt`, `music/MusicMixerEngine.kt`, `music/MusicCaptureRouter.kt` |
| Mic volume, ducking, singer mode, singer capture source | Mixer kernel gains; capture source = reflective rewrite of `WebRtcAudioRecord.audioSource` + recorder restart | `music/MusicMixKernel.kt`, `rtc/GxCaptureSwitcher.kt`, `rtc/GxSingerSource.kt` |
| Mute (module mute, recorder released under music, 0.12.2 close after a muted publish) | `JavaAudioDeviceModule.setMicrophoneMute`; reflection on `WebRtcAudioRecord` privates `useAudioRecord`, `audioRecordStateLock`, `audioRecord`, `audioThread`, `nativeCalledStartRecording`, `clientCalledStartRecording`; the orchestration is in Dart (`LocalAudioTrack.mute/unmute`, `GravixEngineMicMute`) | `music/MusicMicRelease.kt`, `GravixClientPlugin.recorderNativeState`, Dart `track/local/audio.dart` |
| Refused mic start guard | `JavaAudioDeviceModule` record error callback (reflection-installed in Flutter) | `rtc/GxRecordStartGuard.kt` |
| Audio scenario `chatRoom` | flutter_webrtc `WebRTC.initialize` options: communication audio attributes, hardware AEC/NS, input 16 kHz, output 48 kHz | Dart `gravix_audio_scenario.dart` |
| Beauty effects | `gravix_effects` (own CameraX camera + GL engine, licensed `com.gravix:gravix-effects*` AARs bundled in the plugin's `android/maven`) + `gravix_effects_webrtc` (`factory.createVideoSource`, a `CapturerObserver` bridge, track added to a flutter_webrtc local stream) | pub `gravix_effects{,_webrtc}` 1.4.x |

## 2. What react-native-webrtc 155 exposes (2026-12-01)

WebRTC build: `org.jitsi:webrtc` (react-native-webrtc declares `155.+`; this
library pins `155.0.1` strictly in `android/build.gradle`), package
`org.webrtc`, a stock libwebrtc. Evidence (reproducible):

```sh
W=node_modules/react-native-webrtc/android/src/main/java/com/oney/WebRTCModule
cat $W/WebRTCModuleOptions.java      # videoEncoderFactory, videoDecoderFactory, audioDeviceModule, logger, fieldTrials
sed -n '/public WebRTCModule(/,/^    }/p' $W/WebRTCModule.java   # no audio processing factory is passed to the factory builder
# the WebRTC jar (from the AAR's libs/libwebrtc.jar):
javap -p org.webrtc.audio.WebRtcAudioRecord                 # no audioBufferCallback / useAudioRecord / start latches
javap -p 'org.webrtc.audio.JavaAudioDeviceModule$Builder'    # no setAudioBufferCallback
javap -p org.webrtc.AudioTrack                               # no setAudioProcessingOptions
javap -p -c 'org.webrtc.audio.WebRtcAudioRecord$AudioRecordThread'  # reads this$0.audioRecord every loop, then read(byteBuffer, capacity)
```

## 3. API map: what the SDK used from `react-native-webrtc` 150.2 (webrtc-sdk build) and its replacement

| Used before | Where | On react-native-webrtc 155 |
|---|---|---|
| `JavaAudioDeviceModule.Builder.setAudioBufferCallback` (pre-APM music mix) | `MusicMixerEngine` | **Capture seam** `processing/GxRecorderSeam.kt`: at each recording start (record-state callback, record thread) WebRTC's AudioRecord is replaced by a `GxAudioRecord` (same source / rate / channels / format / buffer / device, platform AEC + NS re-attached when the builder asked for them). Its `read()` calls `MusicMixerEngine.onBuffer` (same contract, own `CaptureBufferCallback` interface). |
| `ExternalAudioProcessingFactory` capture post-processing (NS -> voice FX -> post-effect music) via `WebRTCModuleOptions.audioProcessingFactoryFactory` | `GravixCaptureProcessing`, `GxNoiseProcessor` | Same chain, fed by the seam: each 10 ms mono frame as int16-scale floats (one band). **Behaviour change: it now runs BEFORE WebRTC's audio processing (software AEC / NS / AGC), not after it.** Stereo capture is passed through unprocessed. |
| `WebRtcAudioRecord.useAudioRecord` + `audioRecordStateLock` (recorder release under music, silent clock) | `MusicMicRelease` | `GxRecorderSeam.released`: the seam stops the hardware recorder and delivers silence that `MusicMixerEngine` clocks (bytesRead = 0); restore restarts it in the next read. A refused restart sets `reopenFailed` and keeps the record thread alive. |
| webrtc-sdk's ADM stopping the AudioRecord when every send stream is muted (0.12.1 mute releases mic) | JS `micPolicy` | Not in stock WebRTC. `GxRecorderSeam.closedByMute`, set from JS (`GravixMicMute.setCaptureClosed`, native `setCaptureClosed`) on every local mic `trackMuted` / `trackUnmuted` and for a mic published while muted (`closeMutedCapture`). |
| `nativeCalledStartRecording` / `clientCalledStartRecording` (recorder state, start guard) | `GravixNativeAudio.recorderNativeState`, `GxRecordStartGuard` | Stock has neither latch. `recorderNativeState.nativeStart` = the record thread runs; the start guard is only the failure reporter, set with `Builder.setAudioRecordErrorCallback` (no reflection; stock has no double-start abort). |
| Reflective `audioSource` rewrite + `stop/init/startRecordingImpl` (singer source, VOICE_COMMUNICATION) | `GxCaptureSwitcher` | `GxRecorderSeam.requestSource`: the record thread swaps in a recorder on the new source between two reads; refused -> stays on the current one. |
| `JavaAudioDeviceModule.setMicrophoneMute` (voice-only mute) | `GxCaptureSwitcher` | `GxRecorderSeam.applyEngineMute`: with the seam attached the voice is zeroed in `read()` before the music (the stock module mute zeroes after `read()`, music included); the module mute is used only while no seam recorder runs. |
| `org.webrtc.AudioTrack.setAudioProcessingOptions` (relax NS / AGC / HPF during music) | `GravixAudioModule` | Not in stock WebRTC: answers `{result: false, code: "rejectedPlatformUnavailable"}` (callers treat it as best effort). WebRTC keeps the processing chosen at capture. |
| `adm.audioOutput.audioAttributes` (package-private) | `WebRtcAudioTrackHelper` | Same fields, private in the stock jar: reflection (`audioOutput`, `audioAttributes`). |
| `WebRTCModuleOptions.defaultTrackVolume` | `GravixRtcModule.setDefaultRemoteAudioTrackVolume` | Removed from the native spec; `AudioSession.setDefaultRemoteAudioTrackVolume` sets a JS default that `registerGlobals()`'s room hook applies with `MediaStreamTrack._setVolume` on each `trackSubscribed`. |
| `WrappedVideoDecoderFactory`, `SimulcastVideoEncoderFactory` (webrtc-sdk Java classes) | `video/*` (Custom encoder / decoder factories) | Not in the stock jar. The factories were removed: react-native-webrtc's defaults (hardware H.264, software VP8 / VP9 / AV1; VP8 simulcast in libvpx). Hardware-encoder simulcast is gone. |
| Same-package helper in the old bridge package (`ThreadUtils`, `getTrack`) | `GravixWebRtcAccess` | No longer needed (it served `setAudioProcessingOptions`); removed. The effects package ships its own same-package helper (`com.oney.WebRTCModule.GravixRtcAccess`). |
| JS: `registerGlobals`, `RTCView` | `src/registerGlobals.ts`, `VideoView` | Same exports in 155. |
| JS: `AudioDeviceModule.setAutomaticAudioSessionConfiguration` (iOS) | `setupIOSAudioManagement` | Not in 155: native `setWebRTCAudioConfiguration` (`RTCAudioSessionConfiguration.webRTCConfiguration`). |
| JS: frame / data-packet cryptors, key provider | not used by this SDK | Not in 155 (E2EE stays not ported). |

The reflected members (`WebRtcAudioRecord.audioRecord` non-final, `audioThread`,
`audioSource`, `isAcousticEchoCancelerSupported`, `isNoiseSuppressorSupported`;
`JavaAudioDeviceModule.audioInput` / `audioOutput`; `WebRtcAudioTrack.audioAttributes`)
are pinned by `WebRtcReflectionContractTest` against the pinned jar and kept by
`consumer-rules.pro`.

## 4. Risks and what to measure on a device

1. **Processing order.** NS, voice effects and the music mix now sit before
   WebRTC's AEC / NS / AGC. With platform (hardware) AEC the recorder already
   delivers echo-cancelled audio; with software AEC a voice effect before AEC
   makes the echo path non-linear. WebRTC's own NS / AGC also stay on during
   a song or with Gravix NS (no runtime switch). Listen for echo, pumping and
   music quality.
2. **Recorder swap.** One extra AudioRecord open per recording start (WebRTC
   opens its own, the seam replaces it before the first read). Check start
   latency, Bluetooth / wired routes (the preferred device is copied), and
   that platform AEC / NS attach to the new session.
3. **Mute releases mic** now reopens the recorder on unmute (first ~100 ms of
   speech may be lost). Check the OS mic indicator.
4. **WebRTC's own recorder still opens** for a moment at every recording
   start (the seam replaces it before the first read), also while the mic is
   closed by a mute: a brief OS mic indicator blink is possible.
5. **Stereo capture** is passed through without the capture chain (NS / voice
   effects run on mono only; WebRTC captures mono by default).
6. **Platform AEC / NS:** WebRTC's own `WebRtcAudioEffects` is moved to the
   swapped recorder's session (`release()` + `enable(session)`), so the
   effect state matches stock and `setNoiseSuppressorEnabled` keeps working.
7. **Mute that releases the mic** is held by `GxRecorderSeam.closedByMute`,
   set on the local mic's `trackMuted` and cleared on `trackUnmuted`, on an
   unmuted publish and on unpublish. A failed reopen retries every 500 ms.
   `restore(waitOpen=false)` no longer waits for the record thread to stop
   (stock WebRTC keeps it running on a track mute).
8. The app must call `GravixRtc.setup(this)` in `Application.onCreate`, before
   the React host starts (unchanged).

## 5. Beauty

Beauty / camera effects stay in separate packages, like Flutter (`gravix_rtc`
depends on `gravix_effects`): `react-native-gravix-effects` +
`react-native-gravix-effects-webrtc` ^1.4.3 (optional peers; 1.5.1+ runs on React Native >=
0.79, 1.4.3 needs >= 0.88; `react-native-webrtc` ^155 by name, so they share this SDK's WebRTC).
The SDK side is JS wiring only (`src/features/beauty.ts`): the effect opens
its own CameraX camera and the SDK publishes the effect's WebRTC track as a
user-provided `LocalVideoTrack` (source camera). The example runs on React
Native 0.88.0 with both packages and `gravixEffectsPack=models`.
