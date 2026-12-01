# iOS native hooks: Flutter gravix_rtc 0.12.2 -> gravix-rtc-react-native

Status 2026-12-01. Reference: Flutter `gravix_cloud` 5c4d44c (`ios/gravix_rtc`).
RN engine: `react-native-webrtc` 155 on `JitsiWebRTC` 155 (a stock WebRTC build,
`RTC` symbol prefix).

## 0. Current state (react-native-webrtc 155): the Gravix audio device

JitsiWebRTC 155 has no audio processing module slot (no
`capturePostProcessingDelegate`, no `RTCAudioBuffer`, no
`RTCDefaultAudioProcessingModule` class in the binary), no AVAudioEngine audio
device module and no ADM observer. `WebRTCModuleOptions` offers only
`audioDevice` (a complete `RTCAudioDevice`, read once in `-[WebRTCModule init]`
and passed to `-[RTCPeerConnectionFactory initWithEncoderFactory:decoderFactory:audioDevice:]`).
Checked against `WebRTC.framework/Headers` and the exported ObjC classes
(2026-12-01). So the capture features run inside a Gravix `RTCAudioDevice`:

- `ios/audio/GxAudioDevice.m` (installed by `GravixRtcSetup.setup()` through
  `GxAudioSetup`, by class name, no react-native-webrtc patch): one VPIO unit
  (Apple AEC / NS / AGC), 16-bit mono at the session rate. Each IO block (any
  size up to 4096 frames, not 10 ms) runs `gx_ns -> gx_fx -> gx_music_post`
  (`gx_pcm.c` int16 <-> float glue, `gx_ios_capture_process` in Swift), then
  `deliverRecordedData`. Playout = `getPlayoutData` + the room-music monitor
  (`gx_ios_monitor_read`), replacing the AVAudioEngine monitor node and the
  ADM observer proxy (removed).
- **Order change** (as Android): the chain runs AFTER VPIO and BEFORE WebRTC's
  software APM (was after it on 150.2). Publish the mic with
  `webrtcProcessingFor(engine)` (WebRTC NS / AGC off) while ours runs.
- **Mute releases mic**: stock WebRTC keeps recording under a track stop
  (`stop()` only disables the track), so the room mic policy calls
  `setCaptureClosed` on every local mic mute / unmute (and closes a mic
  published muted). That is the ONLY iOS mute path with the device (2026-12-01
  review): the policy no longer also sets `stopOnMute` / stops the track (which
  released nothing and made each unmute pay a getUserMedia + replaceTrack).
  Rollback: Info.plist boolean `GravixMuteStopsMicTrack` = YES (exported as a
  `GravixRtcIosAudio` constant; `GravixRoomMicPolicy.iosStopTrackOnMute` is an
  internal / test override, not exported).
  The close is a gate (`ios/audio/gx_adm_state.h`: OPEN / CLOSED /
  CLOSED_UNTIL_STOP) that survives WebRTC's `stopRecording` / `startRecording`:
  a muted mic republished after a full reconnect starts recording on the
  playout-only unit, no input opens (it used to open until the JS re-closed it:
  a mic-indicator flash). It ends with an unmute or a fresh unmuted publish
  (immediate), or, when the muted publication ends for good (final unpublish
  of a stopped track, room left, JS reload = module `invalidate`), with
  `releaseCaptureClose`: closed while WebRTC still records, open once it stops.
  An unpublish that keeps a live muted track (full reconnect, `disconnect(false)`
  from a connect() during a reconnect, `unpublishTrack(t, false)`) does not
  release: that track may be published again. Known limit: a mic whose FIRST
  publish is already muted still opens the input until `localTrackPublished`
  closes it (only republishes are fixed). A newer factory or `terminateDevice` resets it.
  Closed, or while WebRTC records nothing, the unit is a
  playout-only RemoteIO unit (no input, no mic indicator; a listener who never
  publishes never opens the mic). `getRecorderState()` reads the device. Under
  the close no capture reaches WebRTC: room music pauses for listeners and
  holds its position (iOS has no voice-only mute, as before).
- **Audio session**: the device applies
  `RTCAudioSessionConfiguration.webRTCConfiguration` and activates it while
  playing / recording, deactivates when idle; honours `useManualAudio` /
  `isAudioEnabled` (CallKit), restarts on interruption end, route rate changes
  (re-notifies WebRTC of the new rate) and media-services resets.
- **Capability flags**: `voiceEffects`, `noiseSuppression`, `roomMusic`,
  `singerMode` and `muteReleasesMic` are true only when the device is in the
  options slot (installed by `setup()` before React Native starts). WebRTC
  155 initialises the device lazily (first call / track), not when the
  factory is built, so the flag cannot wait for that; `[GravixAudioDevice]
  step=initialize` in the log confirms the factory took it. An app-set
  `audioDevice` or no opt-in (the default): all false, and the mic policy does
  nothing on iOS, so a mute is the core's plain track mute (mic stays open).
- **Factory takeover** (RN reload, a second RN host): `isInitialized` answers
  per WebRTC thread, so a newer factory hands over its delegate and takes the
  device; calls (and `terminateDevice`) from the older factory are no-ops. The
  rule (comment in `ios/audio/gx_adm_state.h`, 2026-12-01 review): one
  recursive control mutex around every lifecycle call and every block hopped to
  the device thread, an atomic owner token + generation, owner re-checked after
  taking the mutex. The takeover holds the mutex while it stops the old unit and
  adopts the new delegate, so an older-factory call in progress (a unit start in
  its init retries, a stop, a terminate) finishes first and every later one is
  a no-op: no double unit dispose, no unit started against the new factory's
  blocks, no terminate of the new factory. Queued blocks / retries carry the
  generation and are dropped after a takeover or terminate. Never taken on the
  IO threads (they read only atomics) nor by `setCaptureClosed` /
  `recorderState`. Host-tested (`ios/tests/host/gx_adm_state_test.c`, plain +
  ThreadSanitizer); not run on an iPhone.
- **Known limits** (review 2026-12-01): VPIO AGC is applied at each unit
  build, so an NS change mid-call takes effect at the next mute / route
  change; NS / FX watchdog budgets are per IO block (two 10 ms blocks at a
  20 ms IO buffer), check for spurious demotion on a device; the studio NS
  Core ML prediction runs on the IO thread (as in Flutter); each mute /
  unmute switches VPIO <-> RemoteIO (expect a short playout gap).
- **Simulator**: on this Mac (iOS 27 simulator) every input unit start fails
  with `AUIOClient_StartIO -66637`, also with WebRTC's own built-in device
  (rollback run), so no IO callback could be observed there.
- **Opt-in (beta, 2026-12-01)**: the device is installed only with the
  Info.plist boolean `GravixAudioDevice` = YES. Absent or NO (the default)
  keeps WebRTC's built-in audio device (features false, a mute is a plain
  track mute with the mic open). It stays opt-in until the section 8b iPhone list has passed.
- Verified SIMULATED only (simulator build + smoke run, jest, C host tests);
  the iPhone list is in section 8b.

The sections below record the 150.2.x port that these sources implement.

## 1. What Flutter hooks, and the RN equivalent

| Flutter (flutter_webrtc fork + WebRTC-SDK 150.7871.01) | Used by | RN (react-native-webrtc 150.2.0, webrtc-sdk build) | Gap |
|---|---|---|---|
| `AudioManager.capturePostProcessingAdapter.addProcessing(_)`: the APM capture post-processing slot (`RTCDefaultAudioProcessingModule.capturePostProcessingDelegate`) | noise suppression, voice effects, post-effect music mix | `WebRTCModuleOptions.sharedInstance.audioProcessingModule` (read once in `-[WebRTCModule init]`). `GravixRtcSetup.setup()` calls `GxAudioSetup.installProcessing`, which sets `RTCDefaultAudioProcessingModule(config: nil, capturePostProcessingDelegate: GxNoiseProcessor.shared, renderPreProcessingDelegate: nil)` (the delegate property is weak; the processor is a process-lifetime singleton), which the app calls before React Native starts. | None. An app that sets its own `RTCDefaultAudioProcessingModule` keeps it; setup then only fills its `capturePostProcessingDelegate` when that is empty (the property can be changed at runtime). Any other APM: the audio features report unsupported. |
| `FlutterWebRTCPlugin.setAudioDeviceModuleObserver(_)`: owns the AVAudioEngine ADM delegate | music monitor node (`configureOutput`), VPIO AGC off (`configureInput`), engine create/release | No setter. `WebRTCModule` sets `adm.observer = AudioDeviceModuleObserver` (property is `weak`, settable). We place `GxAdmObserverProxy` in front: it implements the four graph callbacks (`didCreateEngine`, `willReleaseEngine`, `configureInput`, `configureOutput`), calls the WebRTC module's ADM observer first (Gravix first on `willReleaseEngine`, so its nodes are detached even if a JS handler times out) and returns the WebRTC module result, and forwards every other selector untouched (`forwardingTargetForSelector:` / `respondsToSelector:`), so the WebRTC module session policy and JS round trips keep working. The instance comes from `moduleRegistry moduleForName:"WebRTCModule"` (the module is exported unnamed). The proxy holds the WebRTC module's ADM observer strongly and is itself held by a static, and `respondsToSelector:` mirrors the WebRTC module's ADM observer, so the optional `willEnableEngine` variant it implements is the one called. | Small: installed when the SDK is imported (`src/ios/autoAttach.ts`). If the audio engine was configured before that, the monitor node waits for the next engine configure (next publish / route change). Patch alternative (see 3). |
| `RTCAudioSession` / `RTCAudioSessionConfiguration` | audio session | `RTCAudioSession`, `RTCAudioSessionConfiguration`, `automaticAudioSessionConfig` on the WebRTC module's ADM observer; core module `configureAudio` / `setAppleAudioConfiguration` | None (core agent's module). |
| `adm.setMuteMode`, `adm.stopRecording`, `isRecording` | mute closes mic (0.12.1) | Exported by RN webrtc (`audioDeviceModuleSetMuteMode`, `...StopRecording`, `...IsRecording`) | None. On iOS the 0.12.1 mute is `stopAudioCaptureOnMute` (the track stops, WebRTC stops the ADM recording, the mic indicator goes off): JS wiring. Flutter's iOS mute is the same (track disable + stop, no `setMuteMode`/`stopRecording`: `stopLocalRecording` stops the whole engine and is never used on iOS). JS: `stopOnMute` on the mic track (`GravixMicRelease.attach`) or `stopMicTrackOnMute: true` (default false in gravix-rtc). `getRecorderState()` checks the result; the OS indicator going off is unverified (device test). |

## 2. Feature feasibility (in porting order)

1. **Voice effects** (`gx_fx`, 36 presets): APM slot only. Port as is.
2. **Noise suppression levels** (`gx_ns`: off / standard RNNoise / studio DFN3 Core ML / auto): APM slot + engine `configureInput` (VPIO AGC off). Resolver comes from the `gravix-rtc` JS core (`resolveNs`, `iosChipFromModel`); native gives `nsDeviceFacts`, `nsConfigure`, `nsBenchmark`, `nsGetState`, events.
3. **Karaoke music, post-effect route** (`gx_music_post`: music after NS + effect, mic volume, ducking, delay alignment). NS and the voice effect stay ON during a song (the post route never bypasses them; only the 0.11 input-mixer route did). Singer mode is separate: `nsSetSingerMode` bypasses the NS chain (`GravixSingerCapture.setCaptureSource(src)`, any source but `keep` = bypass on, iOS has no recorder source switch): APM slot for the mix; ADM proxy for the host monitor node. Without the proxy the song still reaches listeners; only the host's own monitor is missing.
4. **Mute releases mic**: JS (`stopMicTrackOnMute`) + `getRecorderState()`.
5. **Audio scenario `chatRoom`**: Flutter ignores the scenario on iOS (Android only). On iOS the only effect is the NS AGC order `none`. Nothing native.
6. **Not ported**: `postMix: false` (0.11 input-mixer rollback route, answers `UNSUPPORTED`); iOS voice-only mute (proposal only in Flutter); beauty (Android-only effects packages, another session owns it: optional peer-dependency hook via RN webrtc `videoEffects` processors, documented only).

## 3. Patch vs. fork

No fork is needed for this scope. The one weak point is the ADM delegate (no chaining API). Options if the proxy proves fragile on a device:
- **(a) patch-package on `WebRTCModule.m`** (about 10 lines): an `WebRTCModuleOptions.audioDeviceModuleDelegate` that the WebRTC module's ADM observer forwards graph callbacks to. Upstreamable.
- **(b) Gravix fork of react-native-webrtc**: only if later features need ADM internals (for example the iOS voice-only mute option (b), a custom `RTCAudioDevice`). Not recommended now.

## 4. Native module shape

To stay out of the shared codegen spec (new spec methods become abstract on Android), the iOS audio features live in a separate interop module `GravixRtcIosAudio` (`RCTEventEmitter`, no codegen), reached only from the iOS branches of the stubs. Fold it into the `GravixRtc` TurboModule once both platforms implement the same methods.

## 5. Build-only verification

No simulator boot and no phones in this pass: the iOS code is compiled (`xcodebuild -sdk iphonesimulator build`), the C cores have host tests, and every runtime audio claim is on the device test list.

## 6. Review notes (Fable review 2026-11-30, addressed)

- WebRTC module name: the prefixed bridge name of the 150.2.x build, not `WebRTCModule` (fixed then; on 155 it is `WebRTCModule`).
- Lifetimes: the capture processor and the ADM proxy are process-lifetime singletons (both delegate properties are weak).
- WebRTC's software NS/AGC are not switched off natively (RN exports no `initAndStartRecording(audioProcessingOptions:)`): publish the mic with `GravixNoiseSuppression.webrtcProcessingFor(engine)` constraints (`noiseSuppression:false`, `autoGainControl:false`), which RN maps to the goog* constraints. Otherwise our AGC stacks on WebRTC's.
- VPIO AGC off and the NS reset on an engine rebuild come from the proxy's `configureInput`; route changes also reset NS through the AVAudioSession observer.
- An app that sets `WebRTCModuleOptions.audioDevice` gets no AudioEngine ADM and no APM, and an app that replaces `audioProcessingModule` after `setup()` drops ours: `GxAudioSetup.isChainLive` re-reads the options for the capability map and `attach`, so the features then report unsupported. Call `setup()` after any own WebRTC options.
- JS sends no `autoMusic` / `vpioAgcOff`: the native defaults (both on, as in Flutter) apply.
- Room music options not applied on iOS: musicMaxBitrate, disableDtxWhileMusic, relaxVoiceProcessing, pauseOnInterruption, continueWhileMic*, syncPosition (documented on `GravixRoomMusic`; bitrate/DTX via gravix-rtc `room.setSingerMode`).
- Review round 2 fixed: the post route no longer bypasses NS + effect during a song; `isInstalled` is an atomic flag (no wait behind a Core ML load); `positionNow` holds on a stale reading and caps extrapolation at 750 ms (Flutter rules); numeric arguments are rounded in JS; unescaped `file://` paths work.
- A mute that releases the mic also silences room music on iOS and holds its position (it counts capture frames).
- Simulator: the AudioEngine ADM can report a zero input rate; the chain and the monitor skip rate 0.

## 7. Vendored C core changes

`native/` (repo root, shared with the Android CMake build) is a copy of Flutter `native/gxns` + `native/gxfx` at 5c4d44c (tests/tools left out), with one change: rnnoise `common.h` and `pitch.c` include `<stdlib.h>`, `<string.h>`, `<math.h>` with angle brackets. The quoted forms resolved through the Pods header map to Folly's `Stdlib.h`; the angle-bracket form builds on Android too. Upstream that change to Flutter so the copies stay identical. The iOS forwarders in `ios/gxcore/apple/units` include the shared files by relative path.

## 8b. iPhone checks for the Gravix audio device (2026-12-01, none run)

1. Join + publish: Android listener hears the iPhone clearly, no echo (VPIO
   AEC) with speaker and earpiece; iPhone hears remote audio at normal volume.
2. Listener only (never publishes): no orange mic dot; playout fine.
3. Mute: orange dot off within ~1 s, `getRecorderState()` `recording` false /
   `captureClosed` true; unmute: voice back within ~0.5 s; a short playout gap
   at each mute / unmute (unit switch) is expected, judge whether acceptable.
   `track.mediaStreamTrack.readyState` stays `live` under the mute (no track
   stop); with `GravixMuteStopsMicTrack` = YES it ends and the unmute
   reacquires (old behaviour).
3b. Muted reconnect: mute, then force a full reconnect (airplane mode ~10 s,
   or a server-side restart): the orange dot must NOT flash on during the
   republish (`[GravixAudioDevice] step=startRecording captureClosed=1`, no
   `unit=vpio` before the unmute); unmute after: voice back at once. Then a
   muted seat leave (unpublish) + an unmuted publish: the mic opens with the
   publish (`step=stopRecording ... released=1`).
3c. RN reload (dev menu Reload, debug build) during a call: `step=initialize
   takeover=1`, no crash, audio works after the rejoin; `terminate ignored=1`
   lines from the old factory are expected.
4. Voice effects, NS standard / studio / auto (`nsGetState` `apmInitRate` = the
   device rate), room music heard by listeners after NS + effect, host monitor
   audible and cancelled from the mic.
5. Route changes mid-call: Bluetooth HFP (16 kHz) in / out, wired headset,
   AirPods A2DP; rate change rebuilds the unit (`[GravixAudioDevice] step=route`).
6. Phone call / Siri interruption, then resume; background + lock screen
   (4096-frame slices); media-services reset (Settings > Developer).
7. CallKit app (`useManualAudio`): audio starts only after `isAudioEnabled`.
8. Whether WebRTC switches its software AEC on with a custom device (double
   echo cancellation / quality) and its AGC (publish with
   `webrtcProcessingFor`).
9. Rollback: remove `GravixAudioDevice` (or set NO) for WebRTC's built-in device again.

## 8. Device tests needed (none run)

1. iPhone, published mic: each voice effect audible to an Android listener; `fxStats` latency; watchdog event.
2. NS standard / studio / auto: `nsGetState` engine, `apmInitRate` > 0 (proves the slot runs); studio benchmark; thermal/battery fallback; Bluetooth HFP route reset.
3. Room music: song heard by listeners after NS + effect; host monitor audible (proxy in place, `graphHooked`/`monitorAttached` true); mic volume, ducking, seek, pause, loop, `onCompleted`; route change mid-song (rate change).
4. Mute releases mic: after `GravixMicRelease.attach` + mute, orange dot off and `getRecorderState().recording` false; unmute restores voice; republish while muted.
5. Session policy unchanged with the proxy: react-native-webrtc `setupIOSAudioManagement` / automatic config still activates and deactivates the session.
