# Feature matrix: Flutter gravix_rtc 0.12.2 → gravix-rtc-react-native 0.2.0

Reference: Flutter `gravix_rtc` 0.12.2 = `Flutter_dart/gravix_cloud` commit
`5c4d44c` (public API = `lib/gravix_rtc.dart` exports). Android native SDK
compared: `Android_native/gravix-rtc-android` main `7133af8c` (0.3.2).

Status:
- **done (core)**: provided by the `gravix-rtc` JS core (0.10.0), re-exported here;
  works in React Native once `registerGlobals()` ran. Not yet exercised on a device.
- **done (RN)**: implemented in this package (JS and/or the `GravixRtc` native module).
- **partial**: part of it works; the note says which part is missing.
- **stub**: typed API in place, throws `GravixUnsupportedError` until the native
  part lands (gated by `getCapabilities().features.<feature>`).
- **external**: provided by another Gravix package.
- **n/a**: not applicable to React Native, or not planned for 0.1.

Path abbreviations: `F:` = Flutter repo (`lib/` = `lib/src/`), `K/` =
`F:android/src/main/kotlin/com/gravitycompile/gravix_cloud/`, `S/` =
`F:ios/gravix_rtc/Sources/gravix_rtc/`, `A/` =
`gravix-rtc-android/gravix-rtc-android-sdk/src/main/java/com/gravixcloud/rtc/`.
RN paths are in this repo.

## Connect, join, tokens

| # | Flutter feature (API) | RN status | RN API / notes | Port sources (Flutter native; Android SDK) |
|---|---|---|---|---|
| 1 | Room service controller (`GravixRoomService`) | partial | No single controller class: `Room` (core) + hooks (`useRoom`, `useParticipant`) + `AudioSession`. A `GravixRoomService`-shaped wrapper is a follow-up. | F:lib/room/gravix_room_service.dart; A/service/GravixRoomService.kt |
| 2 | Connect / disconnect / leaveNow / dispose | done (core) | `room.connect(token)` (0.8.0: the SDK picks the region; `connect(url, token)` deprecated), `room.disconnect()` | F:lib/rtc_core/src/core/room.dart |
| 3 | Token provider (literal / callback / endpoint), `connectWithTokenProvider` | done (core) | `GravixTokenProvider.*`, `connectWithTokenProvider` | F:lib/backend/gravix_token_provider.dart |
| 4 | Local token minting (`GravixTokenBuilder`, `GravixTokenProvider.local`) | done (core + RN) | `createToken`, `GravixTokenProvider.local`; RN adds an HMAC-SHA256 `crypto.subtle` (Hermes has no WebCrypto) — `src/polyfills/subtleHmac.ts`, tested against node crypto | F:lib/backend/gravix_token_builder.dart; A/token/GravixTokenBuilder.kt |
| 5 | Legacy backend client (`GravixCloudBackend`, deprecated) | done (core) | `GravixCloudBackend` | F:lib/backend/gravix_cloud_backend.dart |
| 6 | `GravixJoin` / join url / join events / hooks / log | done (core + RN) | `createGravixJoin(opts)` = `GravixJoin` with `gravixAppStateLifecycle()` (AppState) as the join guard — `src/join/appStateLifecycle.ts` | F:lib/join/*.dart; A/join/GravixJoin.kt |
| 7 | Prejoin (`GravixPrejoin`) | done (core) | `GravixPrejoin` | F:lib/join/gravix_prejoin.dart; A/join/GravixPrejoin.kt |
| 8 | Rejoin policy / room refused | done (core) | `GravixRejoinPolicy` | F:lib/join/gravix_rejoin_policy.dart |
| 9 | Fast join / viewer fast start / restart strategy | done (core) | core fast connect + `warmUpWebRTC`; Flutter's `GravixFastConnectChannel.kt` native helper has no RN port (not needed so far) | F:lib/connect/gravix_fast_join.dart; K/GravixFastConnectChannel.kt |
| 10 | Join phases / timeline / timing logs | done (core) | `joinTimeline`, `RoomEvent.JoinTimeline`, `[GravixJoin]` lines | F:lib/connect/gravix_join_timeline*.dart |
| 11 | Region probe client / prober / sampler | done (core) | `connectOptions.regionProbe`; JS has no isolate (runs on the JS thread) | F:lib/connect/gravix_region_prober.dart; A/regions/* |
| 12–16 | Region selection, cache / init measure, shortlist, failover, region media toggles | done (core) | core region modules. Persistent region cache across app starts: `registerGlobals()` gives the core a native store (SharedPreferences / NSUserDefaults, `regionStore: false` = off) through `setGravixRegionStore`; a no-op on gravix-rtc 0.11 and older, where the cache is in memory only. `startRegionMeasurement()`: pass `networkEvents` (e.g. from NetInfo); without it the `window` fallback gets inert listeners from `registerGlobals()` (no online/offline re-measure) | F:lib/connect/gravix_region_*.dart; A/regions/* |
| 12–16 | Automatic region pick on a fleet URL (the `url` from the token server is only a fallback), join wait | coming with the core auto-region release (not in gravix-rtc 0.11) | Until then the join goes to the `url` the token server returns unless the app sets `connectOptions.regionProbe`. Escape hatch in the new core: `region: { auto: false }` | F:lib/connect/gravix_region_*.dart; A/regions/* |
| 17 | Region / connection / first-audio reports | done (core) | `RoomEvent.RegionReport`, connection report | F:lib/connect/gravix_region_report.dart, gravix_connection_report.dart |
| 18 | Standby (second signal socket, low-RTT upgrade) | done (core) | `room.standby`, `GravixStandbyState` | F:lib/connect/gravix_standby.dart |
| 19 | Prewarm | done (core) | `prewarmJoin`, `room.prewarm` | F:lib/connect/gravix_prewarm.dart |
| 20 | Signal isolate | n/a | JS is single-threaded; the socket runs on the JS thread | F:lib/connect/gravix_signal_isolate.dart |
| 21 | Analytics / join report | done (core) | core analytics join report | F:lib/connect/gravix_analytics.dart |
| 22 | Reconnect policy / timing / recovery options | partial | core reconnect logic works; browser `online`/`offline` events do not exist in RN, so network-change triggers rely on ICE (follow-up: NetInfo bridge) | F:lib/rtc_core/src/gravix_recovery_options.dart; A/room/network/* |

## Media, participants, quality

| # | Flutter feature (API) | RN status | RN API / notes | Port sources |
|---|---|---|---|---|
| 23a | Mic publish / mute (`setMicEnabled`, `muteLocalAudio`) | done (core) | `localParticipant.setMicrophoneEnabled` | F:lib/rtc_core/src/track/local/audio.dart |
| 23b | **Mute releases mic** (0.12.1/0.12.2, `muteReleasesMic`, music keeps playing under mute) | **done (RN), on by default** — Android; iOS only with the opt-in `GravixAudioDevice` = YES (beta), otherwise a plain mute with the mic open | Every Room, automatically (`registerGlobals()` taps `Room.prototype.emit`, `src/micPolicy.ts`); rollback: `registerGlobals({ muteReleasesMic: false })` or `GravixMicRelease.setMuteReleasesMic(false)`. iOS: each published mic gets `stopOnMute`, a mic published muted is stopped. Android: a plain mute stops WebRTC's recorder; a mic published (or republished on reconnect) while muted gets its recorder closed (`closeMutedCapture`, Flutter `recorderNativeState` loop); voice-only mute under music via `GravixRoomMusic.setMicMuted` (no mute signal, song keeps going out, recorder released); a core mute during it hands the mute to the core; leave releases the engine mute. UI: `useMicMuted()` / `GravixMicRelease.isMicMuted(room)` (true also for the voice-only mute, where `track.isMuted` stays false). Device check pending. | K/music/MusicMicRelease.kt, GravixClientPlugin.recorderNativeState; F:lib/rtc_core/src/track/local/music_voice_mute.dart, engine_mic_mute.dart, mic_republish.dart |
| 24 | Camera publish / mute | done (core) | `localParticipant.setCameraEnabled`, `VideoView` | F:lib/rtc_core/src/track/local/video.dart |
| 25 | Camera switch + facing sync | done (core) | `localVideoTrack.restartTrack({ facingMode })`; `facingModeFromLocalTrack` | F:lib/rtc_core/src/track/local/video.dart |
| 26 | Remote mute / participants / user callbacks | done (core + RN) | `RemoteAudioTrack.setVolume`, participant events; hooks `useParticipants`, `useRemoteParticipants`, `useParticipant` | F:lib/rtc_core/src/participant/*.dart |
| 27 | Active speakers | done (core + RN) | `useActiveSpeakers`, `RoomEvent.ActiveSpeakersChanged` | F:lib/rtc_core/src/events.dart |
| 28 | Request high quality / effective quality / video stats | done (core) | core effective quality; adaptive stream gets view size/visibility from `VideoView` | F:lib/room/gravix_effective_quality.dart |
| 29 | Data saver | done (core) | `GravixDataSaver` | F:lib/room/gravix_data_saver.dart |
| 30 | Audio-first | done (core) | `GravixAudioFirst` | F:lib/room/gravix_audio_first.dart |
| 31 | RED mode | done (core) | `GRAVIX_RED_MODES`, publish option | F:lib/room/gravix_red_mode.dart |
| 32 | Large room (room view, publish presets, audio-only fallback, attributes) | done (core) | `partitionRoomView`, `GravixAudioOnlyFallback`, `GravixAttribute`; the React hooks of `gravix-rtc/react` are web-only, RN apps use these helpers directly | F:lib/large_room/*.dart |
| 58 | Connection check | done (core) | `ConnectionCheck` | F:lib/rtc_core/src/connection_check/** |
| 59 | Data channel / data streams / RPC | done (core) | `publishData`, streams (web-streams polyfill), RPC | F:lib/rtc_core/src/data_stream/*, rpc/* |
| 60 | E2EE | n/a (0.1) | needs `RNE2EEManager`-style frame cryptor bridge + real WebCrypto; not ported | F:lib/rtc_core/src/e2ee/* |
| 61 | Stats / uplink watch / media watchdog | done (core) | core stats | F:lib/rtc_core/src/stats/* |
| 62 | ICE transport / simulcast / publish runners | done (core) | react-native-webrtc's own codec factories (2026-12-01; no simulcast wrapper for hardware encoders, VP8 simulcast in libvpx) | A/webrtc/SimulcastVideoEncoderFactoryWrapper.kt |
| 63 | Agent / session / transcription | done (core) | core agent surface | F:lib/rtc_core/src/agent/** |
| 64 | Certificate pinning | n/a | platform TLS | F:lib/rtc_core/src/support/certificate_pinning.dart |
| 65 | Web client entry | n/a | | |

## Audio session and routing

| # | Flutter feature (API) | RN status | RN API / notes | Port sources |
|---|---|---|---|---|
| 33 | **Audio scenario** (`GravixAudioScenario.chatRoom`) | **Android: done** / iOS: done (no-op) | `gravixUseAudioScenario('chatRoom')` — Android: latched natively, `GravixRtc.setup(context, audioScenario = "chatRoom")`, the JS call checks it. iOS: recorded; turns our NS AGC off (Flutter iOS ignores the scenario). | F:lib/rtc_core/src/audio/gravix_audio_scenario.dart; K/rtc/GxMediaEchoTuning.kt |
| 34 | Audio routing v1 (speaker / earpiece / BT / wired) | done (RN) | `AudioSession.configureAudio`, `getAudioOutputs`, `selectAudioOutput`, `setSpeakerphoneOn`, `showAudioRoutePicker`; Android AudioSwitch, iOS AVAudioSession. No route-change event yet. | K/rtc/GxAudioSwitchManager.kt, RouteChangeTracker.kt; S/rtc/AppleAudioOutput.swift |
| 35 | Audio routing v2 (`GravixAudioRouting.v2`) | n/a (0.1) | v1 semantics only | K/rtc/AudioRoutePolicy.kt; F:lib/audio/gravix_audio_routing.dart |
| 36 | Early call audio / foreign call detector | n/a (0.1) | | K/rtc/GxOtherAppAudioMonitor.kt; F:lib/audio/gravix_foreign_call_detector.dart |
| 37 | Other-app audio policy | n/a (0.1) | needs capture switch (pipeline hook) | K/rtc/GxCaptureSwitcher.kt, OtherAppAudioPolicy.kt |
| 38 | Background guard / keep-alive player | n/a (0.1) | iOS: `UIBackgroundModes audio`; Android: app foreground service | K/rtc/GxKeepAlivePlayer.kt |
| 39 | Media-profile echo tuning | n/a (0.1) | part of audio scenario work | K/rtc/GxMediaEchoTuning.kt |
| 40 | Call / foreground service (Android) | n/a (0.1) | app-owned for now | K/rtc/GravixCallService.kt; A/service/GravixCallService.kt |
| 41 | **Screen share** (MediaProjection / broadcast extension) | **stub** | `GravixScreenShare.start/stop` — feature `screenShareService`. rn-webrtc has the capture parts; Gravix service/extension wiring missing | K/rtc/ScreenCaptureService.kt; F:ios/BroadcastExtension/*, S/rtc/BroadcastManager.swift; A/room/track/screencapture/* |

## Native audio features (need a WebRTC audio-pipeline hook)

| # | Flutter feature (API) | RN status | RN API | Port sources |
|---|---|---|---|---|
| 42 | **Noise suppression** (off / standard / studio / auto; RNNoise, DFN3, AGC order, HW / headset NS, studio pack) | **Android: partial** / **iOS: done** | `GravixNoiseSuppression.instance.setMode(mode, options)` / `getState()`; gravix-rtc mode/option types. Both platforms run the shared `native/gxns` core. Android studio DFN3 (arm64) is **opt-in**: `gravixNsStudio=true` in gradle.properties fetches the ~6 MB binaries at build time (pinned SHA-256; `gravixNsStudioDir` or `gravixNsStudioUrl`), default off (studio reports `studio_unavailable`, RNNoise runs). iOS studio = Core ML DFN3 (bundled 2.6 MB). Partial (Android): WebRTC NS / AGC are not switched off for the app. Publish the mic with `noiseSuppression: false, autoGainControl: false` while ours runs (iOS: `webrtcProcessingFor(engine)`). | K/rtc/GxNoiseProcessor.kt, GxNsStudio.kt; native/gxns; S/noise/GxNoiseProcessor.swift |
| 43 | NS policy / report log (`[GravixNS]`) | done (core) | core `noise/policy`, `noise/log` (types + resolver) | F:lib/noise/gravix_noise_policy.dart, gravix_noise_report.dart |
| 44 | **Voice effects** (35 + none) | **Android: done** / **iOS: done** | `GravixVoiceEffects.instance.set(effect)` / `refresh()` / `benchmark(effect, seconds = 5)`; 36 names, Flutter order; shared `native/gxfx` core | K/rtc/GxVoiceFx.kt; native/gxfx; F:lib/voice_fx/gravix_voice_effects.dart |
| 45 | **Singer mode** — publish half (processing off, DTX off, 96 kbps) | done (core) | `room.setSingerMode(on, options)` | F:lib/room/gravix_singer_mode.dart |
| 45b | **Singer mode** — capture source switch + level normaliser | **Android: partial** / iOS: partial | `GravixSingerCapture.setCaptureSource(src)`, `setLevelNormaliser(on)`. Android: recorder source switch + normaliser. iOS: a source other than `keep` bypasses the Gravix chain (Flutter iOS); the normaliser rejects. Pair with the core `room.setSingerMode` for processing / DTX / bitrate. | K/rtc/GxSingerSource.kt; gxns C (normaliser) |
| 46 | **Room music** (file mixed into the mic: start / stop / pause / resume / seek) | **Android: partial** / **iOS: done** | `new GravixRoomMusic(options)` (platform dispatch: `roomMusicAndroid.ts` / `roomMusicIos.ts`), `GravixMusicSource.file/contentUri/asset`. Android: `asset` not yet (use `file`); `musicMaxBitrate` / `disableDtxWhileMusic` are NOT applied (the song goes out at the voice bitrate unless the app calls `room.setSingerMode(true, …)`). iOS: file paths only, post-effect mix only; `musicMaxBitrate` / `disableDtxWhileMusic` go through `room.setSingerMode(true, …)` while the song plays (needs `attach(room)`; an app-owned singer mode is left alone) and are undone on stop. Not ported: Flutter's state / position / completed / error streams, `stopForLeave`, `isSupported` (read `state`, poll `positionNow()`). | K/music/MusicMixerEngine.kt …; S/music/*; F:lib/music/gravix_room_music.dart |
| 47 | Music volume / mic volume / ducking / prepare / loop | **Android: done** / **iOS: done** | `setMusicVolume`, `setMicVolume`, `setDucking`, `setLoop`, `prepare` (Android/iOS: `prepare` only checks the source) | K/music/MusicMixKernel.kt; S/music/GxMusicPost.swift |
| 48 | Music post-effect mix | **Android: done** / **iOS: done** | `GravixMusicOptions.postEffectMix` (iOS: the only route) | K/music/MusicCaptureRouter.kt; native gx_music_post.c |
| 49 | Music under mute (song keeps playing while mute released the mic) | **Android: done (RN)** / iOS: n/a | `GravixRoomMusic.setMicMuted(true)`: voice-only mute (+ recorder release with `continueWhileMicReleased`), see 23b. iOS has no voice-only mute (as Flutter): the song stops for listeners under a mute. `start` on a muted mic is refused on Android. | K/music/MusicMicRelease.kt |
| 50 | Karaoke singer position | **Android: partial** / **iOS: done** | `positionNow()`. Android: a JS wall clock from start/seek (does not read the native `positionMs` / `positionAgeUs`; drifts, and pins at the duration when looping). iOS: native position + age. | K/music/MusicMixerEngine.kt; F:lib/music/gravix_room_music.dart |
| 51 | Listener lyric sync (`gx.music`) | stub | `remotePositionNow(identity)`, `GRAVIX_MUSIC_SYNC_TOPIC`; pure logic, port with #46 | F:lib/music/gravix_music_sync.dart |
| 52 | Music interruption handling | **Android: done** / iOS: stub | part of `roomMusic`; Android: call mode + audio focus | K/music/MusicInterruptionWatcher.kt |
| 52b | `GravixMusicController` (Flutter's older, path-based music API) | n/a (0.1) | Use `GravixRoomMusic`; same native mixer. | F:lib/music/gravix_music_controller.dart |
| 55 | Audio frame capture / FFT visualizer | n/a (0.1) | volume processors could be ported from an Apache-2.0 upstream | K/rtc/FFTAudioAnalyzer.kt, Visualizer.kt; S/rtc/FFTProcessor.swift |
| 56 | Audio processor hook (`TrackProcessor`) | n/a (0.1) | the hook the native features above will use (see below) | K/rtc/AudioProcessors.kt; S/rtc/AudioProcessing.swift; A/audio/AudioProcessingController.kt |
| 57 | Preconnect audio buffer | n/a (0.1) | | F:lib/rtc_core/src/preconnect/pre_connect_audio_buffer.dart; A/audio/PreconnectAudioBuffer.kt |
| 66 | Capture dump (debug) | n/a | | K/rtc/GxCaptureDump.kt |

## Video effects

| # | Flutter feature | RN status | Notes |
|---|---|---|---|
| 53 | Beauty / video effect hook (`GravixVideoEffect`, `GravixCameraEffect`, `GravixBeautyEffect`, `setVideoEffectEnabled/Params`, `videoEffectActive`, `switchCamera`, `setCameraEnabled`, join with the camera) | **Android: done** / iOS: n/a (normal camera) | `GravixRoomCamera(room, { videoEffect: new GravixBeautyEffect() })`, `camera.connect(token)`; wiring over the optional peers `react-native-gravix-effects(-webrtc)` ^1.4.3, 1.5.1+ for RN 0.79 (lazy, absent = normal camera). Differences from Flutter 0.12.2: params merged for the replay (rollback `mergeEffectParams: false`); the effect camera opens during the connect (Flutter: after; rollback `openCameraDuringConnect: false`); replay adds the LUT (`lut` / `lutBytes`); `switchCamera` rejects on errors (Flutter logs); no camera-facing publish; a failed republish closes the camera like Flutter. Sources: `src/features/beauty.ts`; F:lib/src/beauty/*.dart + room service camera part. |
| 54 | Effects pack (download on first use), preload, licence | **Android: done** | `GravixBeautyEffect.availability()` / `ensurePack(onProgress)` / `preload()` / `licenseStatus()`; the rest of the effects API on `beauty.camera` or via `gravixEffects()`. |

## Capability flags (stubs where the platform lacks them)

Each feature below is one capability flag. Flip it to `true` in
`android/.../GravixRtcModule.kt` `getCapabilities()` / `ios/GravixRtc.mm`
`GravixNativeFeatures()` handling when the platform implements it, add the
native methods to `src/native/NativeGravixRtc.ts` (the TurboModule spec), and
replace the `unsupported*()` bodies in the listed JS file with calls to them.
`src/__tests__/unsupported.test.ts` lists every stub call; update it.

| Feature flag | JS API file | Operations |
|---|---|---|
| `voiceEffects` | `src/features/voiceEffects.ts` | set, refresh, benchmark |
| `roomMusic` | `src/features/roomMusic.ts` | attach, prepare, start, pause, resume, stop, seek, setMusicVolume, setMicVolume, setDucking, setLoop, setMicMuted, positionNow, remotePositionNow |
| `muteReleasesMic` | `src/features/micRelease.ts` | setMuteReleasesMic |
| `noiseSuppression` | `src/features/noiseSuppression.ts` | setMode, getState |
| `singerMode` | `src/features/singerMode.ts` | setCaptureSource, setLevelNormaliser |
| `audioScenario` | `src/features/audioScenario.ts` | use |
| `screenShareService` | `src/features/screenShare.ts` | start, stop |

Both platform branches are merged. Every flag except `screenShareService`
is on when the native audio is set up (Android `GravixRtc.setup`, iOS
`GravixRtcSetup.setup()`); then only that flag stays a stub. Android: "done" =
implemented, built and unit tested, NOT device-verified yet. Every flag above except
`screenShareService` is on once `GravixRtc.setup` built the audio device
module. The calls go through a second, Android-only TurboModule `GravixAudio`
(`src/native/NativeGravixAudio.ts`: one generic `call(method, args)` with the
Flutter channel method names + the `GravixAudioEvent` device event), so the
shared `GravixRtc` spec and iOS are untouched. Details and the remaining gaps:
`docs/ANDROID_NATIVE_HOOKS.md`.

### Where the native hooks attach in React Native

Flutter reaches into a patched `flutter_webrtc` (APM capture post-processing
slot, pre-APM `AudioBufferCallback`, recorder access). Since 2026-12-01 the
React Native WebRTC engine is `react-native-webrtc` ^155 (WebRTC builds
`org.jitsi:webrtc` 155.0.1 / `JitsiWebRTC` 155), a stock libwebrtc without
those hooks:

- Android: `WebRTCModuleOptions.audioDeviceModule` (built by `GravixRtc.setup`)
  is the only audio seam. Its record-state callback attaches the Gravix
  capture seam (`GxRecorderSeam`, an AudioRecord swapped in at each recording
  start) that runs the music mix, the capture chain (NS -> voice FX ->
  post-effect music), the recorder release and the capture source switch,
  BEFORE WebRTC's audio processing. Details: `docs/ANDROID_NATIVE_HOOKS.md`.
- iOS: only `WebRTCModuleOptions.audioDevice` (a complete `RTCAudioDevice`).
  Gravix has none yet, so the capture-chain features report unavailable;
  see `docs/IOS_NATIVE_HOOKS.md`.

Standalone (no pipeline hook): routing (done), call/foreground service, screen
share service/extension, keep-alive player, interruption watcher.

## iOS native status (merged from feat/ios-native)

**2026-12-01: on react-native-webrtc 155 the iOS capture-chain features below
(voice effects, noise suppression, room music, singer mode, mute releases mic)
run in the Gravix `RTCAudioDevice` (`GxAudioDevice`), which is OPT-IN (beta):
Info.plist `GravixAudioDevice` = YES. Without it (the default) they report
unavailable and a mute is a plain track mute. Not yet verified on an iPhone;
see IOS_NATIVE_HOOKS.md section 8b.**

Ported from Flutter gravix_rtc 0.12.2 (5c4d44c, `ios/gravix_rtc`). Hooks,
gaps and the patch-vs-fork note: [IOS_NATIVE_HOOKS.md](IOS_NATIVE_HOOKS.md).
Build-verified only (simulator build, host C tests, jest); every runtime
audio claim is on the device test list in that file. The capture-chain
features report `true` only when `GravixRtcSetup.setup()` installed the Gravix
audio processing module.

| # | Feature | iOS status | Notes |
|---|---|---|---|
| 23b | Mute releases mic | opt-in beta (`GravixAudioDevice` = YES); default: plain mute, mic open | As in Flutter iOS: no native code. The room hook sets `stopOnMute` on every published mic and stops a mic published muted (no app call; `GravixMicRelease.attach(room)` remains for a mic published before a setting change); `getRecorderState()` reads the WebRTC audio engine. Under such a mute the song stops for listeners too (no voice-only mute on iOS). |
| 33 | Audio scenario | done (no-op) | Flutter ignores the scenario on iOS; `chatRoom` only turns our NS AGC off. |
| 42 | Noise suppression | done | `gx_ns` (RNNoise) + DFN3 Core ML studio (bundled `gravix_rtc_ns` resource), resolved by gravix-rtc `resolveNs`; studio benchmark per process (no persistent cache). Publish the mic with `webrtcProcessingFor(engine)` so WebRTC's NS/AGC do not stack. LL studio pack download not wired. C core shared with Android in `native/`. |
| 44 | Voice effects | done | `gx_fx`, 36 presets, same native core and order as Flutter. |
| 45b | Singer mode (native half) | partial | `setCaptureSource(src != 'keep')` bypasses the Gravix chain (Flutter iOS); no recorder source switch on iOS; level normaliser is Android only (rejects). |
| 46–48 | Room music, volumes, ducking, post-effect mix | done | Music bitrate / DTX via `room.setSingerMode` while playing. Post-effect route only (`gx_music_post`); `postEffectMix: false` is refused. Sources: file paths; assets must be resolved to a file by the app. Host monitor needs the audio-engine graph hook (installed at SDK import). |
| 49 | Music under mute | n/a | iOS has no voice-only mute (Flutter proposal only). |
| 50 | Singer position | done | `positionNow()` from the native position + its age. |
| 51 | Listener lyric sync | stub | Cross-platform JS, not part of the iOS native port. |
| 52 | Music interruption | stub | Not ported. |
| 53 | Beauty | n/a | The effects packages are Android-only: `GravixBeautyEffect.isAvailable()` is false and `GravixRoomCamera` publishes the normal camera (same app code). |
