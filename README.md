# gravix-rtc-react-native

Real-time voice, video and live rooms for **React Native** (Android and iOS) on
**Gravix Cloud**. The React Native sibling of the Flutter `gravix_rtc` package
and the web `gravix-rtc` package.

> Status: 0.4.0 (React Native 0.79+, old or New Architecture; camera 180p
> stall recovery). 0.2.0 was run on Android phones (Xiaomi Redmi, Infinix)
> on 2026-12-01: join, camera, mic, mute-releases-mic, voice effect and the
> Gravix beauty effects, side by side with Flutter `gravix_rtc` 0.12.2. iOS is
> build- and unit-tested only (no device run), and the beauty effects are
> Android-only. The native audio features (voice effects, room music,
> mute-releases-mic, noise suppression, singer capture, audio scenario) are
> ported from Flutter `gravix_rtc` 0.12.2; screen share is still a typed stub.
> See [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md).

## How it is built

- **JavaScript core:** the published [`gravix-rtc`](https://www.npmjs.com/package/gravix-rtc)
  package (peer dependency). Room, tracks, events, `GravixJoin`, region probe,
  `GravixTokenProvider`, `createToken` and the analytics reports live there
  once, for web and React Native; this package re-exports all of it, so apps
  import from one place.
- **WebRTC engine:** [`react-native-webrtc`](https://github.com/react-native-webrtc/react-native-webrtc)
  ^155 (peer dependency, MIT), the same base as the Gravix effects packages.
- **This package:** `registerGlobals`, `AudioSession`, `VideoView`, hooks, the
  React Native join lifecycle, the `GravixRtc` native module (Kotlin / Obj-C++)
  and the native-feature APIs. Some files are modified from Apache-2.0
  sources; see [NOTICE](NOTICE).

## Install

```sh
npm install gravix-rtc-react-native "gravix-rtc@>=0.10.0 <0.13.0" react-native-webrtc@^155.0.0
```

`gravix-rtc` 0.10.x and 0.11.x both work. npm has 0.10.0 today (2026-12-01);
move to **0.11.0** once it is published: it has the fix for muted room music
being reported as speaking.

React Native **0.79+**, with the New Architecture or the old one (one
package for both). Tested: 0.88.0 New Architecture (React 19.3, Gradle 9.4,
compileSdk 37) and 0.79.7 old architecture on Android (join, mic, audio
features on a phone); iOS on 0.79 builds on both architectures but has not run
on a device yet. On RN 0.79 with Xcode 27, React Native's own `fmt` pod may
fail with consteval errors: build that pod as C++17 in your Podfile
`post_install`. Expo Go is not supported (use a development
build). For the beauty effects add the optional packages (Android):

```sh
npm install react-native-gravix-effects@^1.5.1 react-native-gravix-effects-webrtc@^1.5.1
```

### iOS

1. `cd ios && pod install` (react-native-webrtc 155 brings `JitsiWebRTC`
   155 from the CocoaPods trunk).
2. `Info.plist`: `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`,
   and `UIBackgroundModes` `audio` (+ `voip` for calls).
3. `AppDelegate.swift`, before React Native starts:

   ```swift
   import gravix_rtc_react_native

   GravixRtcSetup.setup()
   ```
4. **Native audio features on iOS (beta, opt-in).** Voice effects, noise
   suppression, room music, singer mode and mute-releases-mic run in a Gravix
   audio device (`RTCAudioDevice`) that has **not yet been verified on a real
   iPhone**. It is off by default: WebRTC's built-in audio device runs and those
   features report unavailable. To try it, add the boolean `GravixAudioDevice`
   = YES to `Info.plist`, and check the iPhone list in
   [docs/IOS_NATIVE_HOOKS.md](docs/IOS_NATIVE_HOOKS.md) section 8b (echo,
   mute indicator, routes, interruptions, CallKit) before you ship it.
5. **Xcode 27 (iOS 27 SDK): the UIScene life cycle is required.** An app
   that still creates its window in `AppDelegate`, as the React Native 0.79
   template does, is stopped at launch with "UIScene life cycle is required
   for apps built with this SDK". This comes from the app template, not from
   Gravix. Add `UIApplicationSceneManifest` to `Info.plist` with
   `UISceneDelegateClassName` = `$(PRODUCT_MODULE_NAME).SceneDelegate`. Keep
   `GravixRtcSetup.setup()` and the `RCTReactNativeFactory` creation in
   `application(_:didFinishLaunchingWithOptions:)`, and create the window in a
   scene delegate:

   ```swift
   class SceneDelegate: UIResponder, UIWindowSceneDelegate {
     var window: UIWindow?
     func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
                options connectionOptions: UIScene.ConnectionOptions) {
       guard let ws = scene as? UIWindowScene,
             let app = UIApplication.shared.delegate as? AppDelegate else { return }
       let window = UIWindow(windowScene: ws)
       self.window = window
       app.reactNativeFactory?.startReactNative(
         withModuleName: "YourApp", in: window, launchOptions: nil)
     }
   }
   ```

   Verified on the iOS 27 simulator with React Native 0.79.7, old architecture
   (2026-12-03).

### Android

1. `MainApplication.kt`, in `onCreate()` before `loadReactNative(this)`
   (on RN 0.79: right after `super.onCreate()`):

   ```kotlin
   import com.gravitycompile.gravixrtc.GravixRtc

   GravixRtc.setup(this)
   ```
2. The library manifest adds the permissions WebRTC and audio routing need
   (`INTERNET`, `ACCESS_NETWORK_STATE`, `CAMERA`, `RECORD_AUDIO`,
   `MODIFY_AUDIO_SETTINGS`, `BLUETOOTH` (API ≤ 30), `BLUETOOTH_CONNECT`);
   request camera/mic at runtime. `GravixRtc.setup(this, audioScenario =
   "chatRoom")` picks the chatRoom scenario (Agora parity).
   `setup` also warms up networking on a background thread (WebView cookie
   store + TLS trust store, main process only), which saves ~250 ms on the
   first join token request. If the app calls
   `WebView.setDataDirectorySuffix()`, do it before `setup`, or pass
   `prewarmNetworking = false`.
3. Audio routing uses `com.github.davidliu:audioswitch` from JitPack; the
   library adds the JitPack repository itself. If your build sets
   `dependencyResolutionManagement { repositoriesMode = FAIL_ON_PROJECT_REPOS }`,
   add `maven { url "https://jitpack.io" }` to `settings.gradle`.
4. Studio noise suppression (DeepFilterNet3, arm64-v8a, ~6 MB) is **off by
   default** and its binaries are not in the npm package. Opt in with
   `gravixNsStudio=true` in `android/gradle.properties`: the build fetches the
   four `.so` files once (pinned SHA-256) from the public `gravix_rtc` repo, or
   from `gravixNsStudioDir=/path` (offline / CI cache), or
   `gravixNsStudioUrl=<base url>`. Without it, `studio` mode reports
   `studio_unavailable` and RNNoise (`standard`) runs.

### Metro (required)

```js
// metro.config.js
const { getDefaultConfig } = require('@react-native/metro-config');
const { withGravixRtc } = require('gravix-rtc-react-native/metro');

module.exports = withGravixRtc(getDefaultConfig(__dirname));
```

This step is mandatory: without it the Hermes bundle fails to compile.
`withGravixRtc` keeps gravix-rtc's browser noise-suppression module (WASM +
`import.meta`, which Hermes cannot compile) out of the bundle.

## Quick start

```tsx
// index.js — once, before any Room exists
import { registerGlobals } from 'gravix-rtc-react-native';
registerGlobals();
```

```tsx
import {
  AudioSession, GravixRoomProvider, Room, Track, useRoom, VideoView,
} from 'gravix-rtc-react-native';

async function join(url: string, token: string) {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  await AudioSession.startAudioSession();
  await room.connect(url, token);           // token from your server
  await room.localParticipant.setMicrophoneEnabled(true);
  return room;
}

function RoomScreen() {
  const { participants, activeSpeakers, tracks } = useRoom(undefined, {
    sources: [Track.Source.Camera],
  });
  return tracks.map((t) => (
    <VideoView key={t.publication.trackSid} trackRef={t} style={{ height: 200 }} />
  ));
}
// <GravixRoomProvider room={room}><RoomScreen /></GravixRoomProvider>
```

Leaving: `await room.disconnect(); await AudioSession.stopAudioSession();`

Speaker: `AudioSession.setSpeakerphoneOn(true | false)`.

## Gravix extras (from gravix-rtc)

- **Tokens:** `GravixTokenProvider.endpoint(url)` / `.callback(fn)` /
  `.literal({ token, url })`, `connectWithTokenProvider(room, {...})`.
  `GravixTokenProvider.local` and `createToken` sign on the device (needs the
  App Certificate in the app; prefer a server). `registerGlobals()` installs an
  HMAC-SHA256-only `crypto.subtle` for this, since Hermes has no WebCrypto.
- **Fast join:** use `createGravixJoin({ tokenProvider })` instead of
  `new GravixJoin(...)`: it is the same `GravixJoin` with the app lifecycle
  (`AppState`) as the join guard (a join left in the background before the
  room screen attached is abandoned). `warm` / `prepare` / `attach` /
  `switchTo` / `leave` work as in the
  [gravix-rtc README](https://www.npmjs.com/package/gravix-rtc).
- **Region selection:** automatic, no setup (needs the gravix-rtc release
  with automatic region selection: upcoming, web 0.12.0; not in 0.11). The SDK
  chooses the region; an app cannot pin one with a url.
  - The `url` from your token server (a Gravix fleet host, `wss://<region>.gravixcloud.com`,
    or any host of https://console.gravixcloud.com/v1/regions) is only the last fallback.
    A `url` that is not a Gravix fleet host (your own server) is dialled exactly as given
    and never measured. Retired hosts are refused.
  - The SDK starts the measurement itself when the `Room` is created. You no longer need
    `startRegionMeasurement`; if you still call it, it works. Remove it when you upgrade.
  - First join is faster: a built-in region snapshot is sampled while the directory loads,
    the signalling connection to the home region opens early (no join before the pick), and
    an early home pick fires when home answered warm twice at 80 ms or less and no rival is
    ahead (from 300 ms; it honours the token region list, media limits and stored anchors).
    Measured on phones in Bangladesh (2026-12-06), blr1 token, always dac1: first join about
    0.54 to 0.6 s on Wi-Fi, 1.2 to 1.3 s on LTE; later joins about 0.3 s on Wi-Fi.
  - `RoomEvent.RegionReport` is emitted for every pick source: `measured`, `homeWarm`,
    `nearest`, `cached`, `est`, `standby`, `token`, `connect-ladder`.
  - `registerGlobals()` keeps the measured region across app starts (`regionStore: false`
    turns that off).
  - Rollbacks: `region: { auto: false }` (see the gravix-rtc README) is the exact 0.11.0
    behaviour, for debugging only. Finer: `GravixRegionHomeGuard.homeFastJoin = false`,
    `GravixRegionHomeGuard.rollbackTo0123()` and the `GravixFirstJoin` flags.
- **Network type (optional):** React Native does not report Wi-Fi vs cellular to the
  core, so both share one region cache and a network switch waits for the refresh
  timer. Pass a NetInfo-like source to fix that (no new dependency; needs a core
  with automatic region selection, a no-op on gravix-rtc 0.11):
  `import NetInfo from '@react-native-community/netinfo'; registerGlobals({ networkInfo: NetInfo })`.
  The source needs `addEventListener(listener(state))` and, optionally, `fetch()`;
  `state.type` is used. Wi-Fi and cellular then keep separate answers and a change
  re-measures.
- **Join:** `prewarmJoin(...)`, `RoomEvent.JoinTimeline`, join retry, standby
  sockets.
- **Singer mode (publish half):** `room.setSingerMode(on, options)`.

## Ping, diagnostics and SDK logs

```tsx
import {
  GravixPingChip, useGravixPing,
  GravixDiagnosticsOverlay, useGravixDiagnostics, gravixDiagnostics,
  gravixSetLogLevel, gravixLogLevel,
} from 'gravix-rtc-react-native';
```

- **Network ping:** `useGravixPing(room)` returns the round trip to the server
  in ms (`undefined` until the first sample). `<GravixPingChip room={room} />`
  shows it as a coloured dot and text. Props: `thresholds`
  (`{ goodBelowMs: 100, fairBelowMs: 250 }`), `colors`
  (`good` / `fair` / `poor` / `unknown`), `style`, `textStyle`, `placeholder`
  (default `'-- ms'`) and `render(ms, level)` to draw your own. The app needs
  no server address.
- **Diagnostics:** `useGravixDiagnostics(room, { log })` returns the latest
  snapshot; `gravixDiagnostics(room).sample()` takes one now;
  `<GravixDiagnosticsOverlay room={room} />` shows it on screen and renders
  nothing in a release build unless you pass `enabledInRelease`. A snapshot
  holds: path (round trip, transport udp / tcp / relay, uplink estimate),
  camera and beauty output fps, each sent layer (size, fps, kbps, hardware or
  software encoder, loss, NACK, PLI, quality limit), received video (fps, loss,
  freezes, dropped frames), received audio (loss, concealed share, jitter),
  recent errors and plain-language `warnings`. No server address, IP or host
  name is in a snapshot, and error messages are redacted. It polls every 2 s,
  only while something listens and the room is connected.
- **SDK log level:** `registerGlobals({ logLevel })`, `gravixSetLogLevel(level)`
  and `gravixLogLevel()`, with `'off' | 'error' | 'warn' | 'info' | 'debug'`.
  The default is `'off'` in a release build (the SDK prints nothing to the
  device log) and `'info'` in a debug build. `'debug'` also turns on
  react-native-webrtc's own lines.
- **Wired headset (Android, 0.6.1):** plugging a wired headset in during a call
  is handled automatically; no app change.
- **Camera guard (0.6.2):** while a `GravixRoomCamera` runs with an effect
  (beauty) camera, a second `getUserMedia({ video })` from the app would take
  the camera away from the live (Android closes the live camera, about a 1 s
  video drop). The SDK now refuses that request with a `NotReadableError`
  whose message says why; audio-only requests pass. Use the `GravixRoomCamera`
  (`switchCamera()`, `setCameraEnabled()`) instead of opening the camera
  again, and do not retry the request in a loop. Each refusal is added to the
  diagnostics `errors`. `gravixEffectCameraOpen()` tells whether the effect
  camera holds the camera now. Turn the guard off with
  `registerGlobals({ cameraGuard: false })` or `gravixSetCameraGuard(false)`.

## Native-only features

```ts
import { GravixVoiceEffects, isFeatureSupported, GravixUnsupportedError } from 'gravix-rtc-react-native';

if (isFeatureSupported('voiceEffects')) {
  await GravixVoiceEffects.instance.set('hall');
}
```

`getCapabilities()` reports, per platform, which native features are
available (after `GravixRtc.setup` / `GravixRtcSetup.setup()`). Where one is
missing, calls throw `GravixUnsupportedError` (`code:
'not_supported_on_platform'`, with `feature`, `operation`, `platform`).

### Mute releases the microphone (on by default; iOS: opt-in beta)

As in Flutter `gravix_rtc` 0.12.1+, a mic mute closes the platform recorder
(the OS mic indicator goes off) on every Room, with no app code:
`registerGlobals()` installs a room hook. iOS: only with the opt-in Gravix
audio device (`Info.plist` `GravixAudioDevice` = YES, beta); without it a
mute is a plain track mute and the mic stays open. Android: WebRTC stops the recorder on mute, and a mic
published while already muted (also after a reconnect) gets its recorder
closed. Under room music on Android, `music.setMicMuted(true)` is a voice-only
mute: the song keeps going out and no mute is signalled, so drive the mic
button from `useMicMuted()` (or `GravixMicRelease.isMicMuted(room)`), not from
`track.isMuted`.

Rollback (one flag): `registerGlobals({ muteReleasesMic: false })`.

### Room music bitrate (iOS)

Call `music.attach(room)`: while the song plays, `musicMaxBitrate` and
`disableDtxWhileMusic` are applied through `room.setSingerMode(true, …)` and
undone on stop (an app-owned singer mode is left alone).

### Beauty effects (Android)

The Gravix beauty filter (looks, reshape, makeup; Flutter `GravixBeautyEffect`)
runs through the optional peer packages `react-native-gravix-effects` +
`react-native-gravix-effects-webrtc` (1.5.1+ for React Native >= 0.79; 1.4.3 needs >= 0.88; the same
`react-native-webrtc` ^155). Install both in the app to turn it on; without
them the SDK builds and runs, and the room uses its normal camera.

```ts
import { GravixBeautyEffect, GravixRoomCamera } from 'gravix-rtc-react-native';
import { GravixPreview } from 'react-native-gravix-effects-webrtc';

const beauty = new GravixBeautyEffect({ licenseToken }); // null = watermark
beauty.preload();                                         // when the screen opens
await GravixBeautyEffect.ensurePack(onProgress);          // gravixEffectsPack=models: download on first use
const camera = new GravixRoomCamera(room, { videoEffect: beauty });
await camera.connect(url, token);             // join; the camera opens during the connect, published when up
// (or: await room.connect(url, token); await camera.setCameraEnabled(true);)
await camera.setVideoEffectParams({ look: 'glow' });
await camera.setVideoEffectParams({ tone: { smoothness: 0.7 } });
await camera.setVideoEffectParams({ lut: 'rose' });      // bright|cool|fade|identity|natural|rose, or lutBytes (base64 PNG); null resets
await camera.setVideoEffectEnabled(false);    // bypass, the camera keeps running
await camera.switchCamera();                  // same track, no republish
await camera.setCameraEnabled(false);         // unpublish + close; on again replays enabled + look + sliders
// preview: <GravixPreview camera={beauty.camera} />
```

Use `GravixRoomCamera` for the camera instead of
`localParticipant.setCameraEnabled` (both together open two cameras). The
camera closes on leave (`RoomEvent.Disconnected`); call `camera.dispose()`
when the screen goes away. Params (`look` / `lookBytes`, `tone` / `region` / `reshape`, `lut` /
`lutBytes`) are merged across calls and replayed in that order after every
camera reopen (a new camera session starts empty). Flutter replays only the
last call; rollback `mergeEffectParams: false`. `connect()` opens the effect
camera while the room connects (Flutter opens it after the connect); rollback
`openCameraDuringConnect: false`. If the room drops the camera track (a failed
republish after a reconnect), the camera closes and the next
`setCameraEnabled(true)` reopens it. `switchCamera()` rejects on an error
(e.g. no second camera); Flutter only logs it.

The camera is published with Flutter's profile,
`GRAVIX_CAMERA_PUBLISH_OPTIONS` (800 kbps / 24 fps top layer, one 180p rung at
160 kbps, balanced degradation); `publishOptions` overrides it and `{}` goes
back to the room's publishDefaults.

Everything else of the effects API (overlays, stickers, stats,
`currentValues()`) is on `beauty.camera` while it runs, or via
`gravixEffects()`. Calls made there directly are **not** replayed after a
camera reopen; use the params above for what must survive.

Android setup for the effects (same as Flutter): `gravixEffectsPack=models` in
`android/gradle.properties` downloads the effects pack on first use
(`ensurePack`); the effects packages need portrait orientation, the New
Architecture and the `INTERNET` permission (their manifest adds it).

#### Licence token (no watermark)

Like Flutter, the effects licence token comes from **your server**, not from
the SDK: in the Gravix customer panel open the App ID's **Effects** page,
enable it, add the Android package name and the SHA-256 of every signing
certificate you ship (debug and release: `./gradlew signingReport`), and
press **Create token**. Pass it as `new GravixBeautyEffect({ licenseToken })`.

- The token is bound to the package name + signing certificate: another APK
  gets `WRONG_PACKAGE` / `WRONG_CERT`.
- Its expiry follows the App ID's package (30 days rolling with wallet balance
  only). The native SDK renews it by itself at
  `console.gravixcloud.com/v1/effects/license` (daily while OK, every 5 min
  while refused and in the last 10 min); offline it stays valid until it
  expires.
- No token or a refused one: the effects keep running with a "Gravix Cloud"
  watermark + QR; nothing stops or crashes.
- `await GravixBeautyEffect.licenseStatus()` reads the state: `OK`, `MISSING`,
  `INVALID_SIGNATURE`, `MALFORMED`, `WRONG_PACKAGE`, `WRONG_CERT`, `EXPIRED`,
  and after the online check `LIMIT`, `REVOKED`, `UNKNOWN_APP`; null without
  the effects packages. The licence is set once, at the first camera open.

The room join token is separate and works as for every Gravix SDK:
`GravixTokenProvider.endpoint(tokenUrl)` (your server signs it) or
`GravixTokenProvider.local` / `createToken` (signs on the device; needs the App
Certificate in the app).

#### Not on iOS (yet)

The effects packages are Android-only. On iOS, `GravixBeautyEffect.isAvailable()`
is false and `GravixRoomCamera` publishes the normal camera, so the same app
code runs on both platforms. The example's iOS project has not been rebuilt on
React Native 0.88.

## Development

```sh
node .yarn/releases/yarn-4.18.1.cjs install   # or: corepack yarn install
npx tsc && npx eslint "**/*.{js,ts,tsx}" && npx jest
npx bob build
cd example/android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
cd example/ios && pod install && xcodebuild -workspace GravixRtcReactNativeExample.xcworkspace \
  -scheme GravixRtcReactNativeExample -sdk iphonesimulator -configuration Debug build
```

The example app (`example/`) joins a room with a server URL and a join token
and shows participants, speaking state, mic/camera/speaker controls and video,
the beauty effects panel (`example/src/EffectsPanel.tsx`) and the beauty
baseline device harness (`example/src/BeautyBaseline.tsx`, started with
`am start --es role beauty ...`).

## License

MIT, Copyright (c) 2026 Gravity Compile. Includes code under the Apache
License 2.0 ([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)); see
[NOTICE](NOTICE).
