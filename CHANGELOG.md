# Changelog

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
