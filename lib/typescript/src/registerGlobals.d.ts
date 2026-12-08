import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { type IOSAudioSessionPolicy } from './audio/AudioManager.js';
import { type GravixLogLevel } from './features/sdkLogs.js';
import { type GravixNetInfoSource } from './features/networkInfo.js';
import { type StallRecoveryConfig } from './features/publishStallRecovery.js';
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
     * src/features/publishStallRecovery.ts). true (default), false = off
     * (rollback), or settings to override. At most 1 reconnect per call, only
     * when the low window is a clean link, and a room still low after it is
     * marked narrow; `{ conservative: false }` restores the 0.4.0 behaviour
     * (2 reconnects, no link gate).
     */
    publishStallRecovery?: boolean | Partial<StallRecoveryConfig>;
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
     * A NetInfo-like source (`import NetInfo from '@react-native-community/netinfo'`)
     * so the region measurement knows Wi-Fi from cellular and re-measures when the
     * network changes. Optional: without it all networks share one cache and only
     * the refresh timer re-measures. A no-op on gravix-rtc 0.11 and older.
     */
    networkInfo?: GravixNetInfoSource;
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