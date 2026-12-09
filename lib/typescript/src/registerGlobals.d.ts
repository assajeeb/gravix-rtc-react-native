import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { type IOSAudioSessionPolicy } from './audio/AudioManager.js';
import { type GravixLogLevel } from './features/sdkLogs.js';
import { type GravixNetInfoSource } from './features/networkInfo.js';
import { type StallRecoveryConfig } from './features/publishStallRecovery.js';
import { type VideoLayerFloorConfig } from './features/videoLayerFloor.js';
import type { GravixNoiseSuppressionMode } from 'gravix-rtc';
export interface RegisterGlobalsOptions {
    /**
     * The SDK's log level: 'off' | 'error' | 'warn' | 'info' | 'debug'. Default:
     * 'off' in a release build (nothing from the SDK in the device log: no
     * server address, room or user), 'info' in a debug build. 'debug' adds
     * react-native-webrtc's own lines.
     */
    logLevel?: GravixLogLevel;
    /**
     * While a GravixRoomCamera effect (beauty) camera is live, reject a second
     * `getUserMedia({ video })` with NotReadableError instead of letting it take
     * the camera away from the live (Android evicts the live camera for ~1 s).
     * Default true.
     */
    cameraGuard?: boolean;
    /**
     * iOS: let the audio engine configure and activate the AVAudioSession as
     * playout/recording start and stop (see `setupIOSAudioManagement`).
     * Default true. No effect on Android.
     */
    autoConfigureAudioSession?: boolean;
    /** iOS: prefer the loudspeaker while publishing the mic. Default true. */
    preferSpeakerOutput?: boolean;
    /** iOS: a custom per-engine-state session policy. */
    iosAudioSessionPolicy?: IOSAudioSessionPolicy;
    /**
     * Install the HMAC-SHA256-only `crypto.subtle` stand-in when the runtime has
     * no WebCrypto, so local join tokens (`createToken`,
     * `GravixTokenProvider.local`) work on Hermes. Default true.
     */
    cryptoHmacShim?: boolean;
    /**
     * Mute releases the microphone on every Room (Flutter 0.12.1+ default):
     * iOS (Gravix audio device) closes the mic input on mute, Android mics published while muted get their
     * recorder closed. Default true; `false` is the one-flag rollback (no room
     * hook installed, the plain core mute).
     */
    muteReleasesMic?: boolean;
    /**
     * Android: send the microphone processing constraints (`autoGainControl`,
     * `noiseSuppression`, `echoCancellation`) under the `goog*` names libwebrtc
     * reads, so a capture asked for without WebRTC AGC / NS really runs without
     * them (Flutter parity). Default true (0.2.1); `false` is the rollback (the
     * names go through unmapped and WebRTC's AGC / NS stay on, as in 0.2.0).
     * No effect on iOS.
     */
    mapAudioConstraints?: boolean;
    /**
     * Android: libwebrtc's own AGC on the microphone (AGC1 FixedDigital, +9 dB
     * with a limiter). true (default) = follow the `autoGainControl` capture
     * option; false = always off. Needs `mapAudioConstraints`. No effect on iOS.
     */
    androidWebRtcAgc?: boolean;
    /**
     * Android: noise suppression mode a mic capture starts with when the app
     * has not set one (Flutter parity: `auto`, WebRTC AGC off while ours runs).
     * Default 'auto'; `false` is the rollback (0.3.0: no NS, WebRTC AGC on).
     */
    noiseSuppressionOnJoin?: GravixNoiseSuppressionMode | false;
    /**
     * Android: reconnect once when the camera publish is stuck at the lowest
     * layer on a clean path (the "180p stall", see
     * src/features/publishStallRecovery.ts). OFF by default since 0.7.1: its full
     * reconnect resets the send estimate and freezes viewers, and with simulcast
     * plus the layer floor (`videoLayerFloor`) it is not needed. Opt in with
     * `true` or settings (`{ enabled: false, ... }` keeps it off). Run time:
     * `gravixPublishStallRecovery.config.enabled = true`. At most 1 reconnect per
     * call, only when the low window is a clean link; `{ conservative: false }`
     * restores the 0.4.0 decisions (2 reconnects, no link gate).
     */
    publishStallRecovery?: boolean | Partial<StallRecoveryConfig>;
    /**
     * Android simulcast: lower the top camera layer's `minBitrate` after every
     * camera publish so the top layer starts on a low estimate and the estimate
     * can grow (see src/features/videoLayerFloor.ts). Default on,
     * `{ topMinBps: 150_000 }`; `false` = off (rollback); settings to override
     * (`topMinBps`, `midMinBps`). Run time: `gravixVideoLayerFloor.config`.
     */
    videoLayerFloor?: boolean | Partial<VideoLayerFloorConfig>;
    /**
     * 0.7.2, debug builds only: one console warning per connection when the
     * first camera publish lands more than 2 s after the mic's (mic first, camera
     * later can hold simulcast video at the low layer for many seconds; see
     * src/features/mediaOrder.ts and `gravixPublishCameraThenMic`). Default
     * true; never prints in a release build. `false` = no warning.
     */
    mediaOrderWarning?: boolean;
    /**
     * Keep the measured nearest region across app starts: gives the gravix-rtc
     * core a persistent store (SharedPreferences / NSUserDefaults through the
     * `GravixRtc` native module) for its region cache. Default true. Has an
     * effect only with a core that picks the region itself
     * (`setGravixRegionStore`); a no-op on gravix-rtc 0.11 and older. `false` =
     * the core's own cache (in memory, gone on app restart).
     */
    regionStore?: boolean;
    /**
     * Where the region measurement learns the network type (Wi-Fi / cellular /
     * ethernet, VPN in the cache key) and when it changed, so each network keeps
     * its own answer and a switch re-measures. 0.8.0 default: the `GravixRtc`
     * native module (Android ConnectivityManager, iOS NWPathMonitor; read every
     * 3 s while the app is active), nothing for the app to pass. A NetInfo-like
     * source (`import NetInfo from '@react-native-community/netinfo'`) still
     * wins when given. `false` = no feed (rollback: the 0.7.x "unknown"). A
     * no-op on gravix-rtc 0.11 and older and on a native build without
     * `getNetworkState`.
     */
    networkInfo?: GravixNetInfoSource | false;
    /**
     * Android: recordable room audio (opt-in, default false). Screen recorders
     * capture "internal audio" through AudioPlaybackCapture, which never
     * captures voice-call playback, so by default a screen recording of a room
     * is silent. true = while no microphone is published, the room plays as
     * media (USAGE_MEDIA, ALLOW_CAPTURE_BY_ALL, audio mode NORMAL, media
     * routing: no earpiece, the volume keys move the media volume); while the
     * local mic is published (muted or not) and from a mic capture on, the
     * default voice-call profile (MODE_IN_COMMUNICATION, echo cancellation).
     * The switch runs mid-call on mic publish / unpublish. Run time:
     * `gravixRecordableAudio.setEnabled(false)` (rollback) / `(true)`. Capture needs Android 10+ and
     * the app's manifest must not set `allowAudioPlaybackCapture="false"`.
     * No effect on iOS. See `GravixRecordableAudio`.
     */
    recordableAudio?: boolean;
    /**
     * 0.8.0: `VideoView` remounts its native view when the shown track changes
     * (a resubscribe reuses the stream id and URL, and the native view ignores
     * an unchanged URL, so it kept the dead track: frozen or black video until
     * a rejoin). Default true; `false` = no remount (rollback). Run time:
     * `gravixVideoView.remountOnTrackChange`.
     */
    videoViewRemount?: boolean;
    /**
     * 0.8.0: `GravixRoomCamera.switchCamera()` keeps the capture size + fps and asks for the
     * other lens by deviceId (no restart when the phone lists none). Default true; `false` =
     * the 0.7.x facingMode-only restart (rollback). Run time: `gravixCameraFlip.keepCaptureFormat`.
     */
    cameraFlipKeepFormat?: boolean;
    /**
     * 0.8.0: `VideoView` keeps a render-presence count on remote video tracks, so gravix-rtc's
     * receive watcher leaves a video nobody draws alone (also with adaptive stream off).
     * Default true; `false` = no count (rollback). Run time: `gravixVideoView.renderPresence`.
     */
    videoViewRenderPresence?: boolean;
}
/** What the gravix-rtc core reads to tell it runs in React Native (`getReactNativeOs`). */
export type GravixReactNativeGlobal = {
    platform: string;
    devicePixelRatio: number;
};
/**
 * Installs WebRTC and the web APIs gravix-rtc needs into the React Native
 * runtime. Call once, at app start, before any `Room` is created.
 * Safe to call more than once.
 */
export declare function registerGlobals(options?: RegisterGlobalsOptions): void;
/** Test hook: lets a test call `registerGlobals` again. @internal */
export declare function __resetRegisterGlobalsForTests(): void;
//# sourceMappingURL=registerGlobals.d.ts.map