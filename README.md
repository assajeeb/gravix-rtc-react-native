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
npm install gravix-rtc-react-native gravix-rtc@^0.13.0 react-native-webrtc@^155.0.0
```

Needs `gravix-rtc` **0.13** (peer range `>=0.13.0 <0.14.0`): the release
that joins with a token only, picks the region itself and fails over to the
next region.

React Native **0.79+**, with the New Architecture or the old one (one
package for both). Tested: 0.88.0 New Architecture (React 19.3, Gradle 9.4,
compileSdk 37) and 0.79.7 old architecture on Android (join, mic, audio
features on a phone); iOS on 0.79 builds on both architectures but has not run
on a device yet. On RN 0.79 with Xcode 27, React Native's own `fmt` pod may
fail with consteval errors: build that pod as C++17 in your Podfile
`post_install`. Expo Go is not supported (use a development
build). For the beauty effects add the optional packages (Android):

```sh
npm install react-native-gravix-effects@^1.6.2 react-native-gravix-effects-webrtc@^1.6.2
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
5. WebRTC build (0.7.0): the library swaps react-native-webrtc's
   `org.jitsi:webrtc` for `io.github.webrtc-sdk:android` in every project, so
   hardware H.264 sends all simulcast layers. Rollback: `gravixWebrtcSdk=false`
   in `android/gradle.properties`. Apps on Gradle Isolated Projects or the
   configuration cache should set `gravixWebrtcSdk=false` if the build
   complains about the cross-project substitution.
   libwebrtc's own logcat output follows the SDK log level (off in a release
   build = nothing). To force it for a support build, pass
   `GravixRtc.setup(this, webrtcLogSeverity = Logging.Severity.LS_INFO)`;
   setting `WebRTCModuleOptions.loggingSeverity` directly is overridden while
   the level is off.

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

async function join(token: string) {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  await AudioSession.startAudioSession();
  await room.connect(token);                // token from your server; the SDK picks the region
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

- **Tokens:** `GravixTokenProvider.endpoint(tokenEndpoint)` / `.callback(fn)` /
  `.literal({ token })`, `connectWithTokenProvider(room, {...})`. A token
  answer needs no `url`.
  `GravixTokenProvider.local` and `createToken` sign on the device (needs the
  App Certificate in the app; prefer a server). `registerGlobals()` installs an
  HMAC-SHA256-only `crypto.subtle` for this, since Hermes has no WebCrypto.
- **Fast join:** use `createGravixJoin({ tokenProvider })` instead of
  `new GravixJoin(...)`: it is the same `GravixJoin` with the app lifecycle
  (`AppState`) as the join guard (a join left in the background before the
  room screen attached is abandoned). `warm` / `prepare` / `attach` /
  `switchTo` / `leave` work as in the
  [gravix-rtc README](https://www.npmjs.com/package/gravix-rtc). Full recipe:
  [Fast join (warm before the tap)](#fast-join-warm-before-the-tap).
- **Region selection:** automatic, no setup. Join with the token only
  (`room.connect(token)`); the SDK chooses the nearest region and fails over by
  itself.
  - Where the regions come from: the token's region list, then our
    server-ranked directory (kept on the device, same place, 48 h), then a
    built-in list ranked by the device time zone (Asia/Dhaka -> dac1).
  - Failover: a region that refuses the join (a drained node, a socket closed
    without an answer, a signal timeout) is left for the next one. At most 3
    regions and about 15 s per connect. A refusing region is not the first pick
    for 60 s. An auth refusal (401/403) or your own cancel never fails over.
  - In a call, when the server asks the session to move (a node draining), the
    SDK reconnects to another region; the app does nothing.
  - Older apps: `room.connect(url, token)` still works but is deprecated. A
    Gravix fleet url is only a hint and never decides the region. A url that is
    not a Gravix fleet host (your own server) is dialled exactly as given and
    never measured. Retired hosts are refused.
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
  - Rollbacks: `GravixRegionFailover.autoFailover = false` (no join or restart
    failover), `GravixRegionFailover.rollbackTo0123()` (one call: every gravix-rtc
    0.13.0 change off: the failover ladders, the time-zone pick, the retry hint,
    the drain move, the restart ladder, the standby refusal parsing, the receive
    watcher, the React Native no-observed-view fix
    `GravixVideoFixes.rnUnobservedNoPause`, the H.264 answer trim
    `GravixVideoFixes.h264KeepCodec`, the background pause
    `GravixVideoFixes.rnBackgroundPause` and the empty-list drain move
    `GravixRegionFailover.emptyLeaveMoves`; `GravixRegionFailover.restoreDefaults()`
    turns it back on), `region: { auto: false }` (the exact 0.11.0 behaviour, for
    debugging only). Finer: `GravixRegionHomeGuard.homeFastJoin = false`,
    `GravixRegionHomeGuard.rollbackTo0123()` and the `GravixFirstJoin` flags.
- **Network type:** automatic since 0.8.0. The `GravixRtc` native module tells
  the region measurement Wi-Fi, cellular or ethernet, and whether a VPN is on,
  so each keeps its own answer and a switch re-measures. A NetInfo-like source
  still wins when you pass one
  (`registerGlobals({ networkInfo: NetInfo })`); `networkInfo: false` turns the
  feed off.
- **Stuck remote video:** gravix-rtc's receive watcher asks a frozen or black
  remote video for a keyframe, then resubscribes it, without a rejoin.
  `registerGlobals()` tells it when the app is in the background (from
  `AppState`). `VideoView` keeps a draw count on each remote video it shows
  (`gravixRenderers`), so the watcher can leave alone a track whose visible
  `VideoView`s all went away (hidden, unmounted, or showing another track),
  also with adaptive stream off (gravix-rtc 0.13 reads the count; its
  rollback is `GravixReceiveWatch.renderPresenceGate = false`).
  A track you draw with your own `RTCView` stays watched, unless a
  `VideoView` showed it earlier (its count then stays at 0). Rollback:
  `GravixReceiveWatch.enabled = false` (the watcher only),
  `registerGlobals({ videoViewRenderPresence: false })` (no draw count), or
  `GravixRegionFailover.rollbackTo0123()` (all of gravix-rtc 0.13.0).
- **Background pause:** with adaptive stream on, a remote video shown in a
  `VideoView` pauses 5 s after the app goes to the background and resumes as
  soon as it comes back (the web already did this). `registerGlobals()`
  supplies the app state; nothing to wire. A video drawn by your own
  `RTCView` is never paused this way. A video in picture-in-picture is never
  paused either: pass `pictureInPicture` to that `VideoView`, or call
  `setGravixPictureInPicture(true/false)` from your PiP state (Android PiP
  pauses the activity, so the app reads as backgrounded; without this the PiP
  picture froze after 5 s). It needs JS to keep running in the
  background (Android with a foreground service); where JS is frozen nothing
  is sent. Rollback: `GravixVideoFixes.rnBackgroundPause = false`.
- **H.264 stays H.264:** a camera published with `videoCodec: 'h264'` can no
  longer fall back to VP8 on the same track (the server treated that as an
  invalid codec change; H.264 viewers saw black). If no H.264 encoder works at
  all, that track sends no video. Rollback:
  `GravixVideoFixes.h264KeepCodec = false`.
- **Warm-up:** `room.prepareConnection()` takes no URL; it warms the region
  the join will use. `prepareConnection(url, ...)` still works and is
  deprecated.
- **Join:** `prewarmJoin(...)`, `RoomEvent.JoinTimeline`, join retry, standby
  sockets.
- **Singer mode (publish half):** `room.setSingerMode(on, options)`.

## Fast join (warm before the tap)

A join is slow when all of its work starts at the tap: the token fetch, the
region pick, a cold TCP + TLS + WebSocket to the server, and app work in
front of `connect()`. Pakhi Live and Tuki Live (Flutter, same server) join in
about 0.3 to 0.6 s because they do that work while the room list is on
screen. The tap then only sends the join on a socket that is already open.
The same pattern with this package:

| When | Call | What it buys |
| --- | --- | --- |
| App start | `startGravixRegionAuto()`, one `createGravixJoin({ tokenProvider })` | region measured, tokens cached |
| Card on screen (rank 0..n) | `join.warm(req, { role: 'visible', rank })`, at most every 40 s per card | token cached; standby socket for ranks 0 to 2 |
| Finger down on a card | `join.warm(req, { role: 'touched' })` | token + standby for the card under the finger |
| The user's own room | `join.warm(req, { role: 'ownRegion' })` | publish token + standby before Go Live |
| Tap | `join.prepare(req, ...)`, first thing, before navigation or room fetch | the connect starts now, beside your app work |
| Room screen mounts | `await join.attach(req)` | the connected `Room` |
| Swipe to the next room | `join.switchTo(next, { beforeConnect })` | old room left and new one joined, never two sessions |
| Gate refuses or user backs out before the room screen | `join.abandon(req)` | no ghost viewer |
| Real exit | `join.leave()` | |

Ask for microphone and camera permission **before** the tap (onboarding, the
Go Live screen). A permission prompt inside the join path stops the join
until the user answers.

### 1. App start

```ts
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import {
  AudioSession,
  GravixPrejoin,
  GravixTokenProvider,
  GravixTokenReuse,
  Room,
  RoomEvent,
  closeGravixStandbys,
  createGravixJoin,
  registerGlobals,
  startGravixRegionAuto,
  type GravixJoinEvent,
  type GravixTokenRequest,
  type JoinTimelineReport,
} from 'gravix-rtc-react-native';

registerGlobals();
startGravixRegionAuto(); // measure the regions now, not at the first tap

declare function getSessionToken(): string; // your app's login session

// One per app (or per signed-in user). createGravixJoin = GravixJoin with the
// AppState lifecycle guard; `new GravixJoin()` has no guard in React Native.
export const join = createGravixJoin({
  tokenProvider: GravixTokenProvider.endpoint('https://<your-token-endpoint>', {
    reuse: GravixTokenReuse.fastJoin, // cached tokens are reused at the tap
    headers: () => ({ Authorization: `Bearer ${getSessionToken()}` }),
  }),
  onEvent: (e: GravixJoinEvent) => console.log('[join]', e.kind, e.sinceTap, e.detail ?? ''),
});
```

A Parse Cloud Function or your own fetch works too:
`GravixTokenProvider.callback(async (req) => callMyBackend(req), { reuse: GravixTokenReuse.fastJoin })`.
Keep the same provider for warm and join: the cache is in the provider.

### 2. Permissions before the tap

```ts
export async function askAvPermissions(): Promise<boolean> {
  // iOS: ask in onboarding with your permission library; otherwise the system
  // prompt appears at the first microphone publish, inside the join.
  if (Platform.OS !== 'android') return true;
  const r = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    PermissionsAndroid.PERMISSIONS.CAMERA,
  ]);
  return Object.values(r).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}
```

### 3. Warm the cards on screen

```ts
const WARM_EVERY_MS = 40_000; // per card; list rebuilds must not refetch tokens
const lastWarm = new Map<string, number>();
let onScreen: GravixTokenRequest[] = []; // the cards visible now, in rank order

export function viewerRequest(roomId: string, me: { id: string; name: string }): GravixTokenRequest {
  // Build it the same way everywhere: room + identity + name + canPublish is the cache key.
  return { room: roomId, identity: me.id, name: me.name, canPublish: false };
}

export function warmVisible(request: GravixTokenRequest, rank: number): void {
  const now = Date.now();
  const last = lastWarm.get(request.room);
  if (last !== undefined && now - last < WARM_EVERY_MS) return;
  lastWarm.set(request.room, now);
  if (lastWarm.size > 32) lastWarm.delete(lastWarm.keys().next().value!);
  void join.warm(request, { role: 'visible', rank }); // never throws
}

// onPressIn of a card: always (the token is cached, the socket open is idempotent)
export function warmTouched(request: GravixTokenRequest): void {
  lastWarm.set(request.room, Date.now());
  void join.warm(request, { role: 'touched' });
}

// The user's own room (Go Live / Create Room screen): every 40 s while shown;
// the timer ticks pass activity: false (token only, no socket).
export function warmOwnRoom(request: GravixTokenRequest, activity = true): void {
  void join.warm(request, { role: 'ownRegion', activity });
}

// <FlatList onViewableItemsChanged={onViewableItemsChanged} ... />
type Card = { roomId: string };
declare const me: { id: string; name: string };
export const onViewableItemsChanged = ({
  viewableItems,
}: {
  viewableItems: Array<{ item: Card; index: number | null }>;
}) => {
  onScreen = viewableItems.map((v) => viewerRequest(v.item.roomId, me));
  onScreen.forEach((r, rank) => warmVisible(r, rank));
};

// While the list is focused (e.g. useFocusEffect(() => startListWarm())).
// onViewableItemsChanged fires only on a scroll: a list the user just looks at
// must be re-warmed by a timer, or its standby sockets age out (about 110 s).
// React Native gap: the JS core has no standby pool that follows the app
// lifecycle (the Flutter SDK's pool does), so the app does it here.
export function startListWarm(): () => void {
  const rewarm = () => onScreen.forEach((r, rank) => warmVisible(r, rank));
  // half the per-card window, so every card is re-warmed every 40 to 60 s
  const timer = setInterval(rewarm, WARM_EVERY_MS / 2);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') closeGravixStandbys(); // the OS drops them anyway
    if (state === 'active') {
      lastWarm.clear();
      rewarm();
    }
  });
  return () => {
    clearInterval(timer);
    sub.remove();
    onScreen = [];
  };
}
```

Skip cards that will not join at the tap (private or password rooms, the
user's own card with a viewer token), and do not warm list cards while a room
is open. Only ranks 0 to 2 get a standby socket
(`GRAVIX_JOIN_VISIBLE_STANDBYS`); the rest get the token only. A standby is
usable for about 110 s; a warm on a socket 45 s or older opens a replacement,
so the 40 s re-warm keeps one fresh. `join.tokenProvider.peek(request)` tells
whether a usable token is cached (no I/O).

### 4. The tap

```ts
function createRoom(): Room {
  const room = new Room({ adaptiveStream: true, dynacast: true });
  // bind your listeners here; they are in place before the connect starts
  room.on(RoomEvent.JoinTimeline, (r: JoinTimelineReport) => {
    console.log('[timeline]', JSON.stringify({
      tapToConnectStart: r.ms.tapToConnectStart,
      token: r.ms.token,
      tokenFromCache: r.tokenFromCache,
      standby: r.standby?.outcome,
      wsOpen: r.ms.wsOpen,
      ice: r.ms.ice,
      tapToFirstAudio: r.ms.tapToFirstAudioPlayoutProxy,
    }));
  });
  return room;
}

declare function navigateToRoom(request: GravixTokenRequest): void;

export function onCardPress(request: GravixTokenRequest): void {
  const tapAt = Date.now();
  // FIRST, before any room fetch, analytics or navigation: the join runs beside them.
  join.prepare(request, {
    createRoom,
    connect: async (room, target) => {
      await Promise.all([
        AudioSession.startAudioSession(),
        // Not room.connect(target.token): defaultConnect passes the
        // region the warm chose (so the standby is used) and the token timing.
        GravixPrejoin.defaultConnect(room, target, { joinTimeline: { tapAt } }),
      ]);
    },
  });
  navigateToRoom(request);
}

// A gate after the tap refused the room (password, payment, ban), or the user
// backed out before the room screen opened.
export function onGateRefused(request: GravixTokenRequest): Promise<void> {
  return join.abandon(request);
}
```

A connect hook replaces the constructor's `connectOptions`: pass yours in
the third argument of `defaultConnect` next to `joinTimeline`. If your
`connect` hook has to do more (publish the mic in the first offer, routing),
keep `GravixPrejoin.defaultConnect` as the connect call inside it, and rethrow
its errors unchanged.

### 5. The room screen

```ts
// Call it when the screen mounts (useEffect), not after your own loading:
// calling attach() claims the session.
export async function onRoomScreenMount(request: GravixTokenRequest): Promise<Room | null> {
  const room = await join.attach(request, { createRoom });
  return room; // null: the join failed or ended (close the screen)
}

export async function onLeaveRoom(): Promise<void> {
  await join.leave();
  await AudioSession.stopAudioSession();
}
```

Room events between the connect and `attach()` are not replayed: after
`attach()` read `room.remoteParticipants` and `room.state`, then listen.
A join nobody attached is left after 20 s (`attachTimeoutMs`), and a join the
app sent to the background before the room screen was shown is abandoned
(the AppState guard from `createGravixJoin`).

### 6. Swipe to the next room

```ts
export function onSwipe(next: GravixTokenRequest): void {
  const tapAt = Date.now();
  join.switchTo(next, {
    beforeConnect: async () => true, // your old screen's cleanup; false cancels
    createRoom,
    connect: (room, target) => GravixPrejoin.defaultConnect(room, target, { joinTimeline: { tapAt } }),
  });
  // then the next screen calls join.attach(next)
}

export function onLogout(): void {
  join.forgetAll(); // drops the previous account's tokens and standby sockets
}
```

`switchTo` warms the new room's token and server itself while the old room
closes. Pakhi also calls `join.warm(next, { role: 'touched' })` at the swipe
gesture, before the switch.

### Check it: the JoinTimeline

Every join logs one `[timeline]` line (above). A warmed join looks like this:

| Field | Warmed | Cold (no warm) |
| --- | --- | --- |
| `standby` (`report.standby.outcome`) | `used` (or `awaited`) | `none` |
| `tokenFromCache` | `true`, `token` about 0 ms | `false`, or no token step at all |
| `tapToConnectStart` | small (expected; `prepare` runs first) | your app work before connect |
| `wsOpen` | near 0 (expected; socket already open) | 1 to 1.5 s on mobile (QudaLive field log) |

- `standby: none`: nothing was warmed for this token. Either no warm
  ran (also: the app came back from the background, where
  `closeGravixStandbys()` closed them, and nothing re-warmed), the request at
  the tap differs from the warmed one (name, `canPublish`), or the connect
  hook dialled the room itself instead of `GravixPrejoin.defaultConnect`.
- `dead` / `expired`: the socket was opened but closed under the app (network
  change, carrier NAT) or was older than about 110 s: the list stopped
  re-warming (see `startListWarm`).
- No `token` step: the join did not go through `GravixJoin` with a token
  provider, or a connect hook dropped `target.tokenTiming` (use
  `defaultConnect`).
- `ice` stays high on a warmed join: that is the network path (`pair`,
  `fallbackDetected` in the report), not the warm.

The `onEvent` log shows the same from GravixJoin's side: `warm` lines with
`cached` / `fetched`, then `prejoinStart`, `tokenReady cached`, `connected`,
`attached`.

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

## Video quality by device (720p on strong phones)

`getGravixVideoProfile()` reads the device once (RAM, low-RAM flag, CPU
cores, SoC, a hardware 720p30 H.264 encoder, thermal state) and returns camera
settings for its tier, ready for `GravixRoomCamera`:

```ts
import { getGravixVideoProfile, GravixRoomCamera } from 'gravix-rtc-react-native';

const p = await getGravixVideoProfile({ codec: 'h264' }); // codec optional: omitted = the room's default
const camera = new GravixRoomCamera(room, {
  shortSide: p.shortSide,
  captureFps: p.captureFps,
  publishOptions: p.publishOptions,
  videoEffect, // optional, e.g. a GravixBeautyEffect
});
```

| tier | when | capture | top layer | lower rungs |
| --- | --- | --- | --- | --- |
| `high` | Android: >= 7 GB RAM, >= 8 cores, hardware 720p30 H.264 encoder, not Unisoc/Spreadtrum; iOS: >= 3.5 GB | 720p / 30 fps | 1.5 Mbps | 180p 160 kbps (30 fps) |
| `standard` | everything else | 540p / 24 fps | 800 kbps | 180p 160 kbps (24 fps) |
| `low` | low-RAM device or < 3 GB RAM | 540p / 24 fps | 600 kbps | 180p 160 kbps (24 fps) |

Since 0.7.1 the `standard` tier is the Flutter SDK's camera default (gravix_rtc
0.14.0, `GRAVIX_CAMERA_PUBLISH_OPTIONS`); every rung runs at the top layer's
frame rate; degradation `balanced`. Apps that pass their own `publishOptions`
keep them.

**Layer floor (Android simulcast, 0.7.1).** After each camera publish the SDK
lowers the top layer's `minBitrate` to 150 kbps, so the top layer starts on a
low send estimate (long-RTT paths) and the estimate can grow; libwebrtc would
otherwise wait for lower targets + ~350 kbps (540p) / ~600 kbps (720p) before
it sends the top layer at all. `registerGlobals({ videoLayerFloor: { topMinBps:
100_000 } })` to change it, `videoLayerFloor: false` to turn it off, run time
`gravixVideoLayerFloor.config`. Info line: `[GravixVideo] layerFloor top=150k ...`.

**Camera first, then the mic (0.7.2).** Publishing the mic first and the
camera seconds later can hold simulcast video at the low layer for many seconds
(seen in the simulator: the send estimate restarts near 300 kbps at camera
start, 540p after ~14 s; camera first: 3-4 s). The SDK never publishes the mic
itself, so when a host turns both on, start the camera first:

```ts
import { gravixPublishCameraThenMic } from 'gravix-rtc-react-native';

await gravixPublishCameraThenMic(
  () => roomCamera.setCameraEnabled(true), // or room.localParticipant.setCameraEnabled(true)
  () => room.localParticipant.setMicrophoneEnabled(true)
);
```

The mic starts when the camera publish resolves or after 200 ms
(`{ micMaxWaitMs }`, at most 250), whichever is first, and also when the camera
fails; the call never rejects (it returns both settled results). In a debug
build the SDK prints one warning per connection when the first camera publish
lands more than 2 s after the mic's; `registerGlobals({ mediaOrderWarning:
false })` turns it off. Release builds print nothing.

**Probe field trial (Android, opt-in, 0.7.2).** `GravixRtc.setup(this,
bweAllocProbe = true)` adds the WebRTC field trial
`WebRTC-Bwe-ProbingConfiguration/alloc_current_bwe_limit:10/`. It lets the
probe sent when the camera starts go past 2x the current estimate, up to the
new allocation (simulator: mic first, camera later, 4 of 4 fast; camera only
unchanged). It is **off by default** until phone tests confirm it. The app's
own field trials stay: `fieldTrials = "..."` and trials already set in
`WebRTCModuleOptions` are merged, one group per name. When the app already sets
`WebRTC-Bwe-ProbingConfiguration`, the parameter is added to that group, and an
app value for `alloc_current_bwe_limit` is kept. libwebrtc reads field trials
once per process, when React Native starts, so set it in `setup`. A later call
to `GravixRtc.setBweAllocProbe()` works only before React Native starts.
iOS: not covered.

**Publish stall watcher: off by default since 0.7.1.** Its full reconnect
resets the send estimate and freezes viewers; with simulcast and the layer floor
it is not needed. Opt in: `registerGlobals({ publishStallRecovery: true })`.

A hot device (Android thermal status severe or worse, iOS serious or critical)
drops one tier; the thermal state is read once with the rest. Web, or a native
build without the device check: `standard`. `getGravixDeviceTier()`,
`getGravixDeviceInfo()` (the raw facts) and `gravixTierFor(info)` (the rules,
pure) are exported too; `getGravixVideoProfile({ tier })` skips the device read.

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
await camera.connect(token);                  // join; the camera opens during the connect, published when up
// (or: await room.connect(token); await camera.setCameraEnabled(true);)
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

The example app (`example/`) joins a room with a join token only and shows participants, speaking state, mic/camera/speaker controls and video,
the beauty effects panel (`example/src/EffectsPanel.tsx`) and the beauty
baseline device harness (`example/src/BeautyBaseline.tsx`, started with
`am start --es role beauty ...`).

## License

MIT, Copyright (c) 2026 Gravity Compile. Includes code under the Apache
License 2.0 ([LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)); see
[NOTICE](NOTICE).
