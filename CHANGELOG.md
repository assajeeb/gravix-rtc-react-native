# Changelog

## 0.8.0 — 2026-12-10

### Auto region: join with a token only

Needs `gravix-rtc` 0.13 (peer range `>=0.13.0 <0.14.0`). Owner rule
2026-12-09: no package asks the app for a server URL. The SDK picks the
nearest region itself and fails over by itself, the same way in every Gravix
SDK.

- `room.connect(token)` (from `gravix-rtc` 0.13) is the documented join.
  `GravixRoomCamera.connect(token, options?)` is new and still declares
  `media: 'video'`.
  - Region choice order: the token's region list, then our server-ranked
    directory (same place, 48 h), then the built-in snapshot ranked by the
    device time zone (Asia/Dhaka -> dac1).
  - A refused region (drained node 500/503, socket closed without a status,
    signal timeout) moves to the next one: at most 3 regions, about 15 s.
  - Auth refusals (401/403) and the app's own cancel never fail over.
- `connect(url, token)` still works but is deprecated.
  - A Gravix fleet URL is only a hint; it never decides the region.
  - Another server's URL (your own server, a test fleet) is dialled exactly as
    given.
- The region measurement now knows the network type without NetInfo.
  - Before, React Native reported "unknown" unless the app passed NetInfo. So
    the cellular join budget never applied, and Wi-Fi, cellular and VPN shared
    one cached region.
  - The `GravixRtc` native module now reports `{ type, vpn }`: Android uses
    ConnectivityManager, iOS uses NWPathMonitor. It is read every 3 s while the
    app is active and not at all in the background.
  - VPN only changes the cache key (`wifi+vpn`). The type stays plain because
    the core budgets by `'cellular'`.
  - It also fills `navigator.connection.type`, so the join request and join
    report carry the network type.
  - An app's own `networkInfo` source still wins.
  - Rollback: `registerGlobals({ networkInfo: false })`.
  - Android uses `ACCESS_NETWORK_STATE`, already in the library manifest. An
    app that strips it reads `unknown`.
  - iOS links `Network.framework` (podspec). Run `pod install` after upgrading.
- The core's remote-video receive watcher (`GravixReceiveWatch`) asks a stuck
  remote video for a keyframe, then resubscribes it, without a rejoin.
  - React Native has no `document`, so `registerGlobals()` now tells it when
    the app is in the background, from `AppState`. Only `background` counts;
    iOS `inactive` does not.
  - An app's own `GravixReceiveWatch.appActive` is kept.
  - Rollback: `GravixReceiveWatch.enabled = false`.
- The example app joins with a token only, and its device-run harness joins
  token-only. `regionAuto=0` keeps the old dial-the-token-server's-URL run.

### Frozen / black remote video

Frozen/black remote video fixes. A viewer could keep a frozen last frame or a
black view until it rejoined (QudaLive report, 2026-12-09). Neither cause below
was caught on a phone; both are code-verified.

- `VideoView` remounts its native view when the shown track changes. The SFU
  reuses the stream id when a track is resubscribed, react-native-webrtc reuses
  the `MediaStream` (and its URL) by that id, and the native `WebRTCView`
  ignores an unchanged URL. So a `VideoView` that stayed mounted through the
  swap kept drawing the removed track. The stream is now read at render time,
  so a new view never starts on the previous track's URL. The same track
  re-rendering does not remount. Adaptive stream moves to the new track once,
  with no size or visibility blip. Rollback: `registerGlobals({
  videoViewRemount: false })` or `gravixVideoView.remountOnTrackChange = false`.
- Android: H.264 remote video has a software decoder fallback. H.264 was decoded
  in hardware only, and the hardware decoder re-inits on every 540p/180p layer
  switch. A failed re-init asked libwebrtc for a software decoder that did not
  exist, so the stream never decoded again. Now libwebrtc's
  `VideoDecoderFallback` switches to Android's software AVC decoder
  (`PlatformSoftwareVideoDecoderFactory`). Hardware stays first. Applies to the
  webrtc-sdk build only (the default). Rollback:
  `GravixRtc.setup(h264DecoderFallback = false)`.

### Publisher: video stopped after a camera flip / black on some cameras

Seen on phones 2026-12-09 (QudaLive frozen/black report). In both, the
hardware H.264 encoder refused a layer and the track left H.264. Stats showed
libvpx: VP8 that H.264 viewers cannot decode, or nothing sent at all.

- Android: every H.264 simulcast layer is encoded at an even size. The hardware
  encoder refuses odd sizes ("MediaCodec requires 2x2 alignment"), and libwebrtc
  aligned only the top layer. A lower layer could come out odd, for example
  135x240 after a flip, or on a camera that only offers 800x600. The layer
  encoder now rounds an odd size down to even (at most 1 px; not cropped).
  Rollback: `GravixRtc.setup(h264EvenLayers = false)`.
  Opt-in: `alignAllLayersInfo` makes libwebrtc align every layer itself.
  Run time: `GravixRtc.setH264EncodeFixes(...)`.
- Android: the H.264 simulcast adapter's fallback encoder is now Android's
  software H.264 encoder (it was the hardware encoder again). It covers
  hardware failures OTHER than size: the encoder instance limit, or a codec that
  fails to configure or start. It does not rescue an odd size, because it has
  the same 2x2 check; even layers (above) are the fix for B1/B2. It sends
  constrained baseline H.264 and reports itself as software, so libwebrtc's CPU
  adaptation applies. If the WebRTC build lacks the internal classes it needs,
  the fallback stays the hardware encoder; there is no crash. Not yet verified
  on a phone.
  Rollback: `GravixRtc.setup(h264SoftwareEncoderFallback = false)`.
- `GravixRoomCamera.switchCamera()` (no effect) keeps the capture size and fps.
  It asks for the other lens by `deviceId` from `enumerateDevices()`. A phone
  that lists no camera with that facing keeps the live camera instead of
  reopening the same lens. Up to 0.7.x the flip passed only `facingMode`, so the
  camera reopened at 1280x720.
  Rollback: `registerGlobals({ cameraFlipKeepFormat: false })` or
  `gravixCameraFlip.keepCaptureFormat = false`.
- The example harness has a debug-only `failFirst=1` launch extra (region
  failover phone case).

### gravix-rtc 0.13 round 5: background pause, H.264 only, draw count

- `VideoView` keeps a draw count on each remote video track it shows
  (`gravixRenderers`; `gravixRenderersOf(track)` reads it): +1 per visible
  view, back down on hide, unmount or a track swap. gravix-rtc's receive
  watcher leaves a track drawn by nobody alone, the React Native reading of the
  web's "attached to no element" check. Before, with adaptive stream off,
  nothing told the watcher, and it could resubscribe a video nobody showed. A
  track never shown by a `VideoView` has no count and stays watched (one
  that a `VideoView` showed earlier and the app now draws with its own
  `RTCView` stays at 0 and is not watched). The gravix-rtc 0.13 watcher
  reads the count (`GravixReceiveWatch.renderPresenceGate`, default true).
  Rollback: `registerGlobals({ videoViewRenderPresence: false })` or
  `gravixVideoView.renderPresence = false`.
- Background pause (gravix-rtc `GravixVideoFixes.rnBackgroundPause`): a
  remote video shown in a `VideoView` with adaptive stream pauses 5 s after
  the app goes to the background and resumes in the foreground.
  `registerGlobals()` already hands gravix-rtc the `AppState` getter; no app
  change. Needs JS running in the background. Not yet phone-verified.
  Picture-in-picture is never paused: `VideoView` has a `pictureInPicture`
  prop, and `setGravixPictureInPicture(on)` sets it for every view (Android
  PiP pauses the activity, so AppState reads `background`; the view used to
  report PiP as always off, and the PiP picture froze after 5 s).
  Rollback: `GravixVideoFixes.rnBackgroundPause = false`.
- H.264 only on an H.264 track (gravix-rtc `GravixVideoFixes.h264KeepCodec`):
  the server's answer for that track keeps the H.264 codecs only, so a failed
  encoder cannot switch the track to VP8. Cost: if no H.264 encoder works at
  all, the track sends no video. Not yet phone-verified. Rollback:
  `GravixVideoFixes.h264KeepCodec = false`.
- `room.prepareConnection()` without a URL; the URL form is deprecated.
- All gravix-rtc 0.13 changes: `GravixRegionFailover.rollbackTo0123()`
  (`restoreDefaults()` turns them back on).

## 0.7.2 — 2026-12-09

- Needs `gravix-rtc` 0.12.3: a Bangladesh phone's first join of the day goes to
  its saved nearest region (dac1) instead of the token's url, only while the
  device time zone is unchanged (another country keeps the old rule). README
  install line: `gravix-rtc@^0.12.3`.

Slow video ramp when the host publishes the mic first and the camera seconds
later (H.264 simulcast 540p + 180p). In the simulator the send estimate
restarted near 300 kbps at camera start and crept up ~40-50 kbps/s, so 540p
came after ~13-14 s, against 3-4 s with the camera first. In the field
(Android) it took up to ~2 min. The 0.7.1 layer floor does not cover this
order.

- New `gravixPublishCameraThenMic(camera, microphone, { micMaxWaitMs })`. It
  starts the camera publish, then the mic when the camera publish resolves or
  after 200 ms (at most 250), whichever comes first. The mic also starts when
  the camera fails. The call never rejects and returns both settled results.
- New debug-build warning, printed once per connection, when the first camera
  publish lands more than 2 s after the mic's. Reconnect republishes do not
  count. Release builds print nothing. `registerGlobals({ mediaOrderWarning:
  false })` turns it off.
- Android, opt-in: `GravixRtc.setup(bweAllocProbe = true)` (default `false`)
  merges the field trial
  `WebRTC-Bwe-ProbingConfiguration/alloc_current_bwe_limit:10/`. In the
  simulator, mic first then camera ramped fast in 4 of 4 runs with it, and
  camera only was unchanged. Phone A/B 2026-12-09 (Infinix, ~245 ms route,
  Wi-Fi): no long stall reproduced (mic first: 1 Mbps on 540p at ~4 s, camera
  first at once) and the trial made no measurable difference, so it stays off.
  - App field trials are kept. An existing `WebRTC-Bwe-ProbingConfiguration`
    group gets the parameter appended, and an app value for
    `alloc_current_bwe_limit` wins.
  - `GravixRtc.setBweAllocProbe()` merges the trial before React Native
    starts; `GravixRtc.currentFieldTrials` reads the result.
- Android: `setup(fieldTrials = ...)` now merges with
  `WebRTCModuleOptions.fieldTrials`, one group per name. 0.7.1 concatenated
  the two strings, so a name set in both appeared twice. Strings with no
  repeated name come out the same as before.
- Example `DiagRun` adds three extras: `micFirstSec`, `camMic` and
  `bweProbe` (set natively in `MainActivity`, cold start only). The
  `switches` line logs them along with the field trial native really set.

## 0.7.1 — 2026-12-08

- Android 12+: wired / Bluetooth headset no longer stays on the loudspeaker at random.
  AudioSwitch turns the speaker on and off within a few ms when it picks the headset, and
  Android 12+ can drop that "off" (the headset icon shows, the sound plays on the
  loudspeaker). The SDK now checks the route 0.4 s and 1.2 s after each device change and
  repairs it. Redmi Note 11 / Android 13 listener: 1 of 4 joins on the loudspeaker before,
  16 of 16 on the headset after. Rollback: `GravixRtc.setup(routeVerify = false)`.

Best with gravix-rtc 0.12.2 (join timeline and NS log fixes below; 0.12.1
still works).

- Video ramp on long-RTT paths (a host far from its region, RTT 150-280 ms,
  sat at a 220-370 kbps estimate for ~2 min with 0 loss, top layer off): new
  **layer floor**. After every camera publish (and republish) on Android the
  SDK sets the top simulcast encoding's `minBitrate` to 150 kbps, so libwebrtc
  turns the top layer on at a low estimate instead of waiting for the lower
  targets + ~350 kbps (540p) / ~600 kbps (720p); with the top layer sending the
  estimate grows. `registerGlobals({ videoLayerFloor })`: default on
  `{ topMinBps: 150_000, midMinBps: 0 }`, `false` = off (rollback); run time
  `gravixVideoLayerFloor.config` / `.onEvent`. One info line per publish:
  `[GravixVideo] layerFloor top=150k layers=2 applied readBack=150k` (hidden in
  release builds like every SDK line).
- Camera defaults now match the Flutter SDK (gravix_rtc 0.14.0):
  `gravixVideoProfileFor('standard')` = 540p / 24 fps, top 800 kbps, one 180p
  rung at 160 kbps / 24 fps, `balanced` (= `GRAVIX_CAMERA_PUBLISH_OPTIONS`,
  already the `GravixRoomCamera` default). `high`: 720p / 30 fps, top 1.5 Mbps,
  180p rung at 30 fps (was 2.2 Mbps + 360p + 180p). `low`: 540p / 24 fps, top
  600 kbps (was 1.1 Mbps). Every rung runs at the top layer's frame rate. A
  lower top target also ramps sooner on long-RTT paths. Apps that pass their
  own `publishOptions` keep them.
- Publish stall watcher **off by default** (`publishStallRecovery`). Its full
  reconnect resets the send estimate and freezes viewers; with simulcast and
  the layer floor it is not needed. Opt in: `registerGlobals({
  publishStallRecovery: true })` (or settings; `{ enabled: false, ... }` stays
  off) or at run time `gravixPublishStallRecovery.config.enabled = true`.
- gravix-rtc 0.12.2: the join timeline no longer mixes a reconnect into the
  first join (a reconnect within the timeline's window moved `wsConnectStart` /
  `joinResponse`, giving `ice = -24202 ms`); React Native no longer tries the
  browser noise suppression, so the harmless `[GravixNS] init eng=browser ...
  browser-ns=true failed cause=Error` line is gone (native rnnoise does NS).
- Example DiagRun: launch extras `regionAuto=0`, `floor=0|1`, `floorBps`,
  `stall=1`, `viewerView=1`, `pd=screen`.

## 0.7.0 — 2026-12-08

Update together with gravix-rtc 0.12.1 (React Native sends the first offer
with the join request: one network round trip less) and
react-native-gravix-effects(-webrtc) 1.6.2 (needed when effects are used:
1.6.1 does not compile against the new libwebrtc).

- Android H.264 simulcast (the fix for blurry / frozen video on weak
  viewers): libwebrtc is now `io.github.webrtc-sdk:android` 150.7871.09 (the
  build the Flutter SDK uses) instead of `org.jitsi:webrtc` 155.0.1, and H.264
  goes through libwebrtc's `SimulcastVideoEncoderFactory` with one hardware
  encoder per layer. Before, an H.264 host sent ONE full-size stream in the
  180p slot (server: "publisher sends more than it declared", only rid q), so
  viewers had no small layer. Verified 2026-12-08: Snapdragon and MediaTek
  hosts send 540x960 + 180x320, both hardware. Phones whose H.264 encoder
  allows fewer than 4 instances keep the single-stream path. Rollback (one
  flag): `gravixWebrtcSdk=false` in the app's `gradle.properties`. Needs
  react-native-gravix-effects(-webrtc) 1.6.2 when effects are used.
- Audio session start/stop run in call order on the audio thread, so a start
  right after a quick stop is no longer skipped; `GravixAudio` lines (SDK log
  level info) show start / activate / device list / stop and a warning when
  the 3 s mode switch wait times out. Verified 2026-12-08: speaker route on
  Xiaomi and Infinix with the audio thread on and off, wired headset
  plug / unplug mid-call.
- No libwebrtc logs in release: at SDK log level `off` (the release default)
  react-native-webrtc gets no logger and `org.webrtc.Logging` is off (0 lines
  in a release session, was ~220). `GravixRtc.setup(webrtcLogSeverity = ...)`
  turns them on for debugging; a level change applies from the next WebRTC
  module start.
- Video quality by device: `getGravixVideoProfile({ tier?, codec? })` returns
  `{ tier, shortSide, captureFps, publishOptions }` for `GravixRoomCamera`.
  Tiers `high` (720p / 30 fps, 2.2 Mbps + 360p and 180p rungs), `standard`
  (540p / 30 fps, 1.5 Mbps + 180p) and `low` (540p / 24 fps, 1.1 Mbps + 180p),
  picked from RAM, low-RAM flag, CPU cores, SoC (Unisoc/Spreadtrum never
  `high`), a hardware 720p30 H.264 encoder (Android) and the thermal state
  (hot = one tier down). Also `getGravixDeviceTier()`, `getGravixDeviceInfo()`
  and the pure rules `gravixTierFor(info)`. New TurboModule method
  `getDeviceInfo` (Android + iOS); an older native build or web gives
  `standard`.
- Join speed (Android): the audio session (AudioSwitch: audio focus,
  MODE_IN_COMMUNICATION, speaker / Bluetooth SCO route, device scanner) runs
  on its own `gravix-audio-session` thread instead of the main thread. A field
  join (2026-12-08) showed a 478 ms audio-service call holding the main thread
  as the room screen opened (38 skipped frames); React Native's JS timers run
  on the main thread's frame clock, so the join's timers waited too. Focus
  changes still reach the listener on the main thread. Rollback (one flag):
  `GravixRtc.setup(audioThread = false)` (or
  `AudioSwitchManager.useAudioThread = false` before React Native starts).

## 0.6.3 — 2026-12-08

- Native logs follow the SDK log level. The package's Android (logcat) and
  iOS (NSLog) lines ([GravixAudio], [GravixNS], [GravixFX], [GravixMusic],
  [GravixAudioDevice], the recorder seam, music engine, ...) now go through a
  native gate set by `gravixSetLogLevel` / `registerGlobals({ logLevel })`
  (new TurboModule method `setNativeLogLevel`). A release build (default
  `off`) prints none of them; a debug build (default `info`) prints them as
  before. Native starts at `off`, so lines written before JS loads (e.g.
  Android `GravixRtc.setup()`, the iOS `step=install` lines) no longer print,
  in debug builds too. An older native binary without the method is ignored.
  Not gated: the optional DeepFilterNet engine's C error line (`gx_dfn_engine.c`,
  only in builds with the NS studio pack). The beauty-effects package's lines
  follow the level through the effects log gate below (effects 1.6.1).
- Recordable room audio (Android, opt-in): `registerGlobals({ recordableAudio:
  true })`. Screen recordings miss the room by default because Android's
  internal-audio capture never records voice-call playback. With the option,
  a listener (no mic published) plays the room as media (USAGE_MEDIA,
  ALLOW_CAPTURE_BY_ALL, MODE_NORMAL, media routing), so screen recorders
  capture it; publishing the mic (and any `getUserMedia({ audio })`) moves
  back to the voice-call profile (MODE_IN_COMMUNICATION, echo cancellation),
  unpublishing / leaving returns to media. On the mic the SDK routes the
  call to a wired headset first, then Bluetooth, else the loudspeaker (never
  the earpiece) when the app started no audio session. The switch runs mid-call: the
  running WebRTC playout moves to a new AudioTrack with the new attributes (no
  reconnect; verified on an Android 13 phone). Media is taken only while a room
  is connecting / connected and only once the playout really moved (never
  without the audio device module or while room music plays); otherwise the
  session stays on voice and JS is told. No live room left (leave or failed
  connect): back to voice; one room's leave does not change another's. A
  native answer later than 1.5 s counts as voice. An app's own
  `configureAudio({ android: { audioTypeOptions } })` is followed by the
  mode's profile again. In the media profile there is no earpiece and the volume keys
  move the media volume. Default off (unchanged, no native call); run-time
  rollback `gravixRecordableAudio.setEnabled(false)`. Sent through
  `configureAudio({ android: { playoutProfile } })`, no new native method;
  an older native binary ignores it. iOS unchanged.
- Effects log gate: `gravixSetLogLevel` / `registerGlobals({ logLevel })`
  (release default `off`) also set the beauty-effects package's native log
  level (`GravixEffects.setLogLevel`, react-native-gravix-effects 1.6.1+;
  `debug` maps to `info`) when the package is installed; older or missing
  packages are skipped. The SDK never turns on `perfLog`. Optional peers
  react-native-gravix-effects / -webrtc now `^1.6.1`.

## 0.6.2 — 2026-12-08

- Camera guard (behaviour change). While a `GravixRoomCamera` runs with an
  effect (beauty) camera, a `getUserMedia({ video })` from the app is refused
  with `NotReadableError` instead of opening the camera a second time. Before,
  Android took the camera away from the live (ERROR_CAMERA_IN_USE, about a
  1 s video drop on each request). Audio-only requests pass. If your app opens
  the camera itself (e.g. on a reconnect), use the `GravixRoomCamera` instead
  and do not retry the refused request in a loop. Each refusal goes to the
  diagnostics `errors`. Off: `registerGlobals({ cameraGuard: false })` or
  `gravixSetCameraGuard(false)`. Also guards react-native-webrtc's own
  `mediaDevices` export.
- The effect camera track ignores `restartTrack()` / `setDeviceId()` (for
  example from `room.switchActiveDevice('videoinput', ...)`), which used to
  replace it with a plain camera; use `switchCamera()`.
- Diagnostics: the freeze baseline restarts after polling pauses, and a
  decoder counter reset gives no value (same as Flutter).
- Diagnostics: a warning when received video freezes or drops frames. Each
  inbound video entry gets `freezesNew` (freezes since the previous sample)
  and `droppedPct` (share of frames dropped before display since the previous
  sample, when at least 30 frames arrived). Nothing on a track's first sample.

## 0.6.1 — 2026-12-08

- Android: a wired headset plugged in during a call now stays the output.
  Some phones (seen on a Redmi Note 11) first report a 3.5 mm headset as
  "headphones", then replace that entry with "headset" once the mic is
  detected. The audio router read that replacement as an unplug and went back
  to the phone speaker. The SDK now ignores that false unplug while a wired
  output is still connected; a real unplug still goes to the speaker. A
  300 ms recheck repairs the route in both directions if the router ever
  disagrees with the phone. No app change needed: `AudioSession.startAudioSession()`
  with the default configuration is enough.
- Native version constants report 0.6.1.

## 0.6.0 — 2026-12-08

- Network ping: `useGravixPing(room)` and `<GravixPingChip room={room} />`
  (round-trip time to the server, colour by level). The SDK finds the server
  itself: the app needs no address.
- Diagnostics for developers: `useGravixDiagnostics(room)`,
  `gravixDiagnostics(room).sample()` and `<GravixDiagnosticsOverlay room={room} />`.
  They report camera/beauty fps, sent layers (size, fps, kbps, hardware or
  software encoder, loss, NACK/PLI), the quality limit (cpu/bandwidth), received
  video and audio (fps, loss, freezes, dropped frames, concealed audio, jitter),
  the transport (UDP/TCP/relay), RTT, uplink estimate, recent errors and
  plain-text warnings. No server address, IP or host name is reported: errors
  are redacted. The overlay renders nothing in a release build unless
  `enabledInRelease` is set.
- SDK log level: `registerGlobals({ logLevel })` or `gravixSetLogLevel(level)`,
  with `'off' | 'error' | 'warn' | 'info' | 'debug'`. Default `off` in a
  release build (no SDK lines in the device log: no server address, room or
  user), `info` in a debug build. `debug` also turns on react-native-webrtc's
  own debug lines. One setting covers the core logger, `[GravixRegion]`
  lines, react-native-webrtc and this package's lines.
- Native version constants report 0.6.0. No native changes otherwise; no
  rebuild beyond the usual update.

Details:

- Received-media stats are read from both peer connections (the core's default
  single peer connection carries received media on the publisher connection).
- Ping and diagnostics poll every 2 s only while something listens and the
  room is connected; they stop when the last listener goes.
- Peer `gravix-rtc` range unchanged (`>=0.10.0 <0.13.0`).

## 0.5.0 — 2026-12-06

- Region is chosen by the SDK (gravix-rtc 0.12); the token `url` is only the
  fallback.
- Native region store (survives app restart): rebuild the app after the update.
- `registerGlobals({ networkInfo })`: optional NetInfo source for region
  measurement (network type and change events).
- Stall-recovery port from gravix_rtc (conservative mode, Android).
- Native version constants report 0.5.0.
- Needs gravix-rtc >= 0.12.0 for automatic region; works on 0.10 and 0.11
  without it. Peer range `>=0.10.0 <0.13.0`.

Details:

- Peer `gravix-rtc` range is `>=0.10.0 <0.13.0` (was `<0.12.0`), so the core
  0.12 with `setGravixRegionStore` is accepted.
- Persistent region store for the gravix-rtc core's automatic region
  selection. `registerGlobals()` hands the core a store backed by the
  `GravixRtc` native module (Android SharedPreferences file
  `gravix_rtc_region_store`, iOS NSUserDefaults keys
  `gravix.rtc.regionStore.*`), so the measured nearest region survives an app
  restart and a cold start joins it at once. No new dependency.
  - New native methods `regionStoreGet(key)` / `regionStoreSet(key, value)`:
    rebuild the app after the update.
  - Feature-detected (`setGravixRegionStore` in the core): a no-op on
    gravix-rtc 0.11 and older, which keep the in-memory cache.
  - Rollback: `registerGlobals({ regionStore: false })`.
  - README: region selection is automatic with that core; the `url` from the
    token server is only a fallback, `region: { auto: false }` is for
    debugging. docs/FEATURE_MATRIX.md no longer lists the join wait as done in
    the core.
- Android publish stall recovery is conservative (port of gravix_rtc
  `publishStallConservative`, commits 15700eb + 6f48488). The low estimate of
  the "180p stall" is most likely a real per-flow cap (600 kbps forced on a
  stuck flow took the round trip to 5-9 s), and no major vendor reconnects
  because bandwidth is low.
  - At most 1 full reconnect per call (was 2). Only a reconnect that was
    accepted counts: a failed or missing one does not use the try. The republish
    after it is watched on: an estimate still below 400 kbps for 5 samples marks
    the link narrow (`cause=narrow-link`,
    `gravixPublishStallRecovery.isNarrow(room)`) and no stall reconnect follows
    in that call. The count and the mark are per call, as in gravix_rtc: they
    are dropped when the room disconnects (`resetCall`), so a Room object used
    for a second connect starts fresh. A full reconnect keeps them.
  - No sample counts while the camera is muted, unpublished or not active, or
    while a region move runs (gravix_rtc `blocked()`): a muted camera can not
    pass as an idle scene, cause a reconnect or mark the link narrow. This also
    applies with `conservative: false`; `cameraChecks: false` switches it off.
  - With `conservative` on, a camera publish while a watch runs replaces that
    watch (0.4.0 dropped the publish).
  - A reconnect only when the whole low window is a clean link: median
    `fractionLost` <= 2 %, median round trip <= 300 ms with the last sample at
    most max(1.5 x the window's lowest, lowest + 50 ms), and the camera's send
    rate (outbound-rtp `bytesSent`) at least half the estimate (else the encoder
    is the limiter; a rate also under 150 kbps is an idle scene and passes,
    `ratio=idle`). One sample above the loss or round-trip limit still fails
    the window, as in 0.4.0. A window that fails is skipped (`cause=lossy-link`
    / `cause=encoder-limited`) and the watch goes on. A value the stats do not
    carry passes its check; a missing estimate or round trip still means no
    reconnect.
  - Every decision event has a `cause`, and its `[gravix] publish stall
    recovery` log line ends with `cause=...`.
  - Rollback: `registerGlobals({ publishStallRecovery: { conservative: false } })`
    (or `gravixPublishStallRecovery.config.conservative = false`) restores the
    0.4.0 behaviour: 2 reconnects (a `maxRecoveries` you set is kept), each
    sample checked on its own, a try counted before it runs, a capped room not
    watched. Two fixes stay on in that mode: the camera checks above and the
    per-call reset.
  - Typed code: `StallRecoveryConfig` gained `conservative`, `cameraChecks`,
    `rttRiseFactor`, `rttRiseSlackS`, `minSendRatio` and `idleSendBps`, and
    `maxRecoveries` is optional (unset: 1, or 2 with `conservative: false`);
    `StallRecoveryEvent` gained `gate`, `skip`, `reset` and `still_low`, and optional `cause` / `reason`
    fields. A full config literal or an exhaustive `switch` needs the new
    members. New exports: `stallLinkVerdict`, `stallRecoveryLimits`.
  - Jest only (fake stats); not run on a phone.

## 0.4.0 — 2026-12-05

Minor, not patch: the Android microphone defaults change (noise suppression on
join, mute hold), which changes loudness and CPU for every app.

Upgrade notes:
- Typed code: `StallRecoveryConfig` gained `iceRestartFirst` and
  `iceRestartStartBps`; `StallRecoveryEvent` gained `reseed`, and a `recover`
  event's mode can be `ice-restart`. A full config literal or an exhaustive
  `switch` needs the new members.
- Noise suppression: set the mode (`GravixNoiseSuppression.setMode`) before the
  first microphone capture. `setMode('off')` after the mic is published keeps
  the capture's AGC off, so the mic is quieter than on 0.3.0 until the next
  capture. The `noiseSuppressionOnJoin: false` rollback restores the join
  default; with an engine set, the capture hook still turns WebRTC AGC off.
- Optional beauty packages: `react-native-gravix-effects` +
  `react-native-gravix-effects-webrtc` stay `^1.4.3`. Install 1.5.1+ for React
  Native 0.79 to 0.87 (1.4.3 needs 0.88).
- Room music: `stop()` during the up to 3 s capture wait wins; no song starts.
- Publish stall recovery: no reconnect when the user leaves (or recovery is
  switched off) while a stats sample is being read. The watcher now checks the
  room state and the switch again after each read and before reconnecting
  (same fix as gravix_rtc 0.12.4, Fable review 2026-12-05).
- Android room music: `start()` now waits up to 3 s for the microphone capture
  to run (Flutter `_waitForCapture` parity). A song started right after
  `setMicrophoneEnabled(true)` failed with CAPTURE_NOT_READY (Redmi,
  2026-12-03). With the fix, a song keeps playing across a Wi-Fi drop and
  reconnect, and listeners hear it again after the reconnect.
- Android room music: `positionNow()` of a looping song starts over at the end
  (it stuck at the duration before).
- Android mute: while a mute holds the recorder closed (no song), WebRTC's
  record thread now waits instead of clocking 12 s of digital silence through
  WebRTC's audio processing (echo canceller, gain control). This is the same as
  Flutter stopping the track on mute. Before, the first seconds after an unmute
  were louder in the acoustic-loop test. Rollback:
  `GravixMicRelease.setHoldWhileMuted(false)`.
- Android mic: a capture the app has not configured noise suppression for now
  starts with Gravix noise suppression `auto`, and WebRTC's AGC is off while
  our engine runs. This matches Flutter, whose room service defaults to
  `GravixNoiseSuppressionOptions()` (auto). Before, an RN mic ran WebRTC's AGC1
  (fixed +9 dB) without our noise suppression and was louder from the first
  open. An app that calls `GravixNoiseSuppression.setMode` keeps its choice.
  Rollback: `registerGlobals({ noiseSuppressionOnJoin: false })`.
- Android publish stall recovery: new option `iceRestartFirst` (default off).
  The first action is an ICE restart plus a re-seed of the send estimate
  (`iceRestartStartBps`, default 1 Mbps) instead of a rejoin; the full reconnect
  stays as the fallback when the stall is still there about 8 s later. Redmi
  2026-12-03: an ICE restart alone gives a new 5-tuple but keeps the stuck
  estimate (WebRTC does not treat a port change as a route change), 0 of 3
  recovered. With the re-seed, 2 of 4 recovered in about 5 s without a rejoin.
  Only a new peer connection recovered every time, so the cap is not per
  5-tuple.

## 0.3.0 (2026-12-02)

- React Native 0.79+ and the old architecture: one package now works on both
  architectures (peer `react-native` >=0.79.0, was >=0.88.0). Android: the
  modules register as TurboModules only when the app builds with the New
  Architecture (`BuildConfig.IS_NEW_ARCHITECTURE_ENABLED`, same rule as the RN
  Gradle plugin). iOS: a bridge module path (`RCT_EXPORT_MODULE`) when
  `RCT_NEW_ARCH_ENABLED` is off. Codegen specs use the bare `Object` type (RN
  0.79's codegen rejects `CodegenTypes.UnsafeObject`; same schema on 0.88).
  Verified 2026-12-02 on a Redmi: RN 0.79.7 old architecture, release build:
  modules load through the bridge, `GravixRtc.setup` reports all audio
  features, join, mic published and heard by a web peer. RN 0.88 New
  Architecture example: join, mute/unmute, voice effect, leave. iOS: builds on
  0.79 old and new architecture (simulator SDK), not run. The optional beauty
  packages (`react-native-gravix-effects*`) need their next release for RN
  0.79 (done on their branch, verified on 0.79.7 old and 0.88.1 new
  architecture; 1.4.3 still needs 0.88).
- Android: the 180p publish stall is now recovered after the fact (a
  mitigation, not a root-cause fix). When the camera has been publishing for a
  few seconds with a bandwidth estimate under 400 kbps while the path is clean
  (RTT up to 0.3 s, no loss on the layers that are sending), the SDK runs a full
  reconnect, and a second one if the stall comes back (`maxRecoveries`,
  default 2). The fresh connection measures the now fast link. What the
  libwebrtc logs show: in the stuck joins the start probe is received at
  ~188 kbps (the same rate, within about 1%, across joins hours apart and for
  short and long probes), and once the link is fast the probe controller never
  probes again ("Not sending probe in bandwidth limited state"). Why the first
  second is that slow is still open; it looks specific to the Redmi (an
  Infinix on the same Wi-Fi and room: 0 of 8 joins stalled, no RTT spike). Probe field trials were
  inconclusive (one run each); `p1:0` aborted libwebrtc once. A resume
  reconnect (ICE restart) keeps the stuck estimate. Measured 2026-12-02 on a
  Redmi over Wi-Fi with a Chrome viewer, 12 joins per arm: recovery on, 8 joins
  started stuck and all 8 ended at 540p (viewer-confirmed, 180p for 14 s with
  one try or 24 s with two); recovery off, 4 of 12 stayed at 180p for the whole
  call. No reconnect fired on a healthy join. Cost per try: the room is
  `reconnecting` for about 2.5 s (RoomEvent Reconnecting / Reconnected; remote
  participants are kept), with a short media gap. Viewers keep the participant
  and see the track re-subscribe. Whether the server counts a try as a new join
  (webhooks, analytics) is not checked. On an uplink that really is slow
  (under 400 kbps with a clean RTT) every camera publish costs up to two tries.
  Safety checks (Infinix, 3 joins each): forced on a healthy link, exactly two
  tries per join, the call went on and viewers kept 540p; camera off/on
  mid-call on a healthy link, no try. Mute across a try (Redmi, forced, 2
  joins x 2 tries): the mic stays muted, the recorder comes back released and
  unmute sends audio again. Not checked: room music across a try. Rollback:
  `registerGlobals({ publishStallRecovery: false })`; settings and events:
  `gravixPublishStallRecovery`.
- Speakerphone acoustic loop (0.2.0 known issue), measured again on
  2026-12-02 with Flutter and React Native interleaved in the same session
  (Redmi, far end loud on the same desk, 5 rounds each, twice): the gap is much
  smaller than the 0.2.0 note says. Seconds above -6 dBFS per 90 s run:
  Flutter 3, 5, 4, 1, 6 and 2, 3, 0, 20, 2; React Native 4, 9, 7, 4, 6 and
  3, 2, 5, 3, 12 (the 0.2.0 numbers came from different days and volumes).
  React Native is louder mostly right after an unmute (React Native stops and
  restarts the same recorder on mute, Flutter opens a new one), but the
  numbers vary a lot between runs. Not fixed: re-arming the platform AEC / NS
  and opening a new recorder on unmute were both tried and not shipped. A
  third session (2026-12-02, 6 rounds of 90 s, interleaved) gave seconds above
  -6 dBFS: Flutter 115 in total (21 after unmute), React Native as shipped 96
  (28), React Native with a new recorder on unmute 153 (32). React Native as
  shipped is no louder than Flutter there; the new recorder is worse. WebRTC's AGC, noise suppression and the capture seam were ruled
  out earlier.
- Android: microphone processing options are sent under the `goog*` names
  libwebrtc 155 reads (`autoGainControl` etc. were ignored before). Rollback:
  `registerGlobals({ mapAudioConstraints: false })`.

## 0.2.0 (2026-12-01)

The first version for npm (0.1.0 was never published); it has everything
listed under 0.1.0 plus:

- iOS: no device run in 0.2.0 (build and unit tests only); the beauty effects
  are Android-only.
- React Native **0.88+** (peer `react-native >= 0.88.0`, `react >= 19.0.0`);
  example on 0.88.0 / React 19.3 / Gradle 9.4 / compileSdk 37.
- Beauty effects (Android) over the optional peers
  `react-native-gravix-effects` + `react-native-gravix-effects-webrtc` ^1.4.3:
  `GravixBeautyEffect`, `GravixRoomCamera`, `GravixBeautyEffect.licenseStatus()`;
  see the README for the licence token.
- `GravixRoomCamera.connect(url, token, options)`: joins with the effect camera
  opening during the connect and published as soon as the room is up; declares
  `media: 'video'`. Measured on a Redmi: camera published ~450 ms sooner.
  Rollback: `openCameraDuringConnect: false`.
- The camera is published with Flutter's profile (`GRAVIX_CAMERA_PUBLISH_OPTIONS`:
  800 kbps / 24 fps, 180p rung at 160 kbps, balanced); measured before: RN
  sent ~950 kbps vs Flutter ~800. Rollback: `publishOptions: {}`.
- Effect params `lut` / `lutBytes`, replayed after look and adjustments.
- A camera track the room drops (failed republish after a reconnect) closes
  the effect camera; the next `setCameraEnabled(true)` reopens it.
  `dispose()` also turns the normal camera off.
- Android `GravixRtc.setup(..., prewarmNetworking = true)`: loads the WebView
  cookie store and the TLS trust store on a background thread at setup (main
  process only), which React Native's first fetch otherwise pays for inside
  the join token request (~250 ms in logcat). Call
  `WebView.setDataDirectorySuffix()` before `setup`, or pass `false`.
- Android: `GravixNoiseSuppression.webrtcProcessingFor()` follows the options
  of the last `setMode` (it used the defaults, so `agcOrder: 'webrtcBeforeNs'`
  / `disableWebRtcNs: false` were ignored).
- Peer `gravix-rtc` `>=0.10.0 <0.12.0` (0.11.0 recommended once it is on
  npm; 0.10.0 is the published one).
- Example: effects panel and the `role=beauty` / `role=audio` device harness.
- `CHANGELOG.md` is in the npm package.
- iOS (beta, opt-in): a Gravix `RTCAudioDevice` (`GxAudioDevice`) brings back
  voice effects, noise suppression, room music, singer mode and
  mute-releases-mic on WebRTC 155. Off unless `Info.plist` `GravixAudioDevice`
  = YES (absent = WebRTC's built-in device, features unavailable). Not yet run
  on an iPhone; see docs/IOS_NATIVE_HOOKS.md section 8b.
  - A muted republish after a reconnect no longer flashes the mic indicator
    (the capture gate opens only for an unmuted track).
  - With the Gravix audio device, closing the device is the only mute path
    (the track is no longer also stopped). Rollback: `Info.plist`
    `GravixMuteStopsMicTrack` = YES.
  - A newer factory's takeover is serialized (atomic owner token): calls from
    an older factory become no-ops.
  - `getRecorderState()` adds `captureReleasePending`.
  - A muted mic lost in a failed reconnect releases the mute close when the
    room disconnects (it stayed closed until the next unmuted publish).

Other known issues:
- With `gravix-rtc` 0.10.0 (the version on npm today) muted room music is
  reported as speaking; 0.11.0 fixes it once published.
- iOS (Gravix audio device): a mic whose first publish is already muted
  briefly opens the input (docs/IOS_NATIVE_HOOKS.md); the mute close is one
  gate per process, so a muted mic in one room also silences an unmuted mic in
  a second room joined at the same time.

Known issue (measured 2026-12-01, Redmi on Wi-Fi, 30+ runs): in roughly a
third of the joins the uplink stalls for about a second right after the camera
publish (RTT 0.06 -> 1-1.6 s; the start probe is received at ~200 kbps).
libwebrtc 155's estimate then stays at ~100-180 kbps for the rest of the
session, so the 540p layer stays paused and viewers get 180p. Flutter
(libwebrtc 150) on the same phone and room did not show the stall. Not fixed
in 0.2.0: re-arming the encoding, `PeerConnection.setBitrate` resets and
`WebRTC-Bwe-LossBasedBweV2/Enabled:false/` all left the estimate stuck.

Known issue (measured 2026-12-01, Redmi on speakerphone, far end played out
loud on the same desk): RN's capture rejects the acoustic loop much less than
Flutter's on the same phone and room: 15-39 s per 90 s run above -6 dBFS
(RN) versus 1-4 s (Flutter, 4 runs). With the far end muted no run went above
-45 dBFS, so the "loud capture" bursts are the acoustic loop, not the capture
chain by itself. Turning Gravix noise suppression on at join (Flutter's
default) did not close the gap in a same-session A/B. Suspects: the capture
chain now runs before WebRTC's audio processing (see 0.1.0) and libwebrtc 155
vs 150. Not fixed in 0.2.0; use a headset or the `chatRoom` scenario for
loud speakerphone rooms.

## 0.1.0 (not published)

First version of the React Native SDK (Android + iOS), on `gravix-rtc` 0.10.0
(the JavaScript core) and `react-native-webrtc` ^155 (since 2026-12-01; see
"WebRTC base" below).

WebRTC base (2026-12-01): `react-native-webrtc` ^155 (WebRTC builds
`org.jitsi:webrtc` 155.0.1 pinned strictly on Android, `JitsiWebRTC` ~> 155.0
on iOS), the base of the Gravix effects packages. Changes that come with it:
- Android: the Gravix audio features run in a capture seam
  (`GxRecorderSeam`): an AudioRecord swapped in at each recording start, which
  mixes room music, runs NS -> voice effect -> post-effect music, releases the
  recorder (music under mute, mute releases mic) and switches the capture
  source. This now runs BEFORE WebRTC's audio processing (AEC / NS / AGC),
  not after it. Runtime per-track processing options are not available
  (`setAudioProcessingOptions` answers `rejectedPlatformUnavailable`).
- Android / iOS: react-native-webrtc's own video codec factories (no simulcast
  wrapper for hardware encoders).
- iOS: voice effects, noise suppression, room music and singer mode report
  unavailable (the WebRTC build has no capture processing slot and no
  AVAudioEngine audio device module); a Gravix `RTCAudioDevice` is the way
  back. The automatic session uses `RTCAudioSessionConfiguration`.
- `AudioSession.setDefaultRemoteAudioTrackVolume` is applied in JS per
  subscribed track.

- `registerGlobals()`: WebRTC + web API globals for gravix-rtc; HMAC-SHA256
  `crypto.subtle` stand-in so local join tokens work on Hermes; UTF-8
  TextDecoder; `GravixReactNativeGlobal`.
- `AudioSession`: configure / start / stop, outputs, `setSpeakerphoneOn`,
  iOS route picker and AVAudioSession configuration; iOS automatic session
  management.
- `VideoView`, hooks (`useRoom`, `useParticipants`, `useTracks`,
  `useActiveSpeakers`, `useParticipant`, `useConnectionState`, ...),
  `GravixRoomProvider`.
- `createGravixJoin` / `gravixAppStateLifecycle`: GravixJoin with the
  React Native app lifecycle as its join guard.
- Native module `GravixRtc` (TurboModule) and `GravixRtc.setup` /
  `GravixRtcSetup.setup` (audio device module, audio session).
- Typed stubs that throw `GravixUnsupportedError` for the native-only
  features: voice effects, room music / karaoke, mute-releases-mic, noise
  suppression, singer capture, audio scenario, screen share service.
- Beauty effects (Android, 2026-12-01): `GravixBeautyEffect`,
  `GravixRoomCamera` (camera on/off with the effect kept, `switchCamera`,
  `setVideoEffectEnabled` / `setVideoEffectParams`, `videoEffectActive`),
  `GravixBeautyEffect.availability()` / `ensurePack()` / `preload()`,
  `gravixEffects()`; Flutter `GravixVideoEffect` / `GravixCameraEffect`
  interfaces. Wiring over the optional peers `react-native-gravix-effects(-webrtc)`
  (absent = normal camera). Params are merged for the replay after a camera
  reopen (Flutter 0.12.2 replays only the last call); rollback
  `mergeEffectParams: false`. The example is on React Native 0.88.0.
- `gravix-rtc-react-native/metro`: Metro helper that keeps gravix-rtc's web
  WASM noise module out of Hermes bundles.
