// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { registerGlobals as webrtcRegisterGlobals } from 'react-native-webrtc';
import { PixelRatio, Platform } from 'react-native';
import { setupURLPolyfill } from 'react-native-url-polyfill';
import {
  CountQueuingStrategy,
  ReadableStream,
  TransformStream,
  WritableStream,
} from 'web-streams-polyfill';
import {
  setupIOSAudioManagement,
  type IOSAudioSessionPolicy,
} from './audio/AudioManager';
import * as gravixCore from 'gravix-rtc';
import { Room } from 'gravix-rtc';
import { installRegionStore } from './features/regionStore';
import {
  createNativeNetworkSource,
  installReceiveWatchAppState,
} from './features/autoRegion';
import {
  applyDefaultSdkLogs,
  gravixSetLogLevel,
  type GravixLogLevel,
} from './features/sdkLogs';
import {
  installNetworkInfo,
  type GravixNetInfoSource,
} from './features/networkInfo';
import { installRemoteVolumeHook } from './audio/remoteVolume';
import {
  gravixRecordableAudio,
  installRecordableAudioHook,
} from './audio/recordableAudio';
import { gravixRoomMicPolicy, installRoomMicHooks } from './micPolicy';
import {
  gravixPublishStallRecovery,
  installPublishStallRecovery,
  type StallRecoveryConfig,
} from './features/publishStallRecovery';
import {
  gravixVideoLayerFloor,
  installVideoLayerFloor,
  type VideoLayerFloorConfig,
} from './features/videoLayerFloor';
import { installAndroidCaptureConstraints } from './android/captureConstraints';
import {
  gravixMediaOrderWarning,
  installMediaOrderWarning,
} from './features/mediaOrder';
import { installGravixCameraGuard } from './features/cameraGuard';
import { gravixVideoView } from './components/VideoView';
import { gravixCameraFlip } from './features/beauty';
import type { GravixNoiseSuppressionMode } from 'gravix-rtc';
import { GravixNoiseSuppression } from './features/noiseSuppression';
import { installDOMException } from './polyfills/DOMException';
import { installSubtleHmacShim } from './polyfills/subtleHmac';
import { installTextCoding } from './polyfills/textCoding';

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

let registered = false;

/**
 * Installs WebRTC and the web APIs gravix-rtc needs into the React Native
 * runtime. Call once, at app start, before any `Room` is created.
 * Safe to call more than once.
 */
export function registerGlobals(options: RegisterGlobalsOptions = {}): void {
  if (options.logLevel) gravixSetLogLevel(options.logLevel);
  else applyDefaultSdkLogs();
  const opts = {
    autoConfigureAudioSession: true,
    preferSpeakerOutput: true,
    cryptoHmacShim: true,
    muteReleasesMic: true,
    mapAudioConstraints: true,
    androidWebRtcAgc: true,
    noiseSuppressionOnJoin: 'auto' as GravixNoiseSuppressionMode | false,
    publishStallRecovery: undefined as
      boolean | Partial<StallRecoveryConfig> | undefined,
    videoLayerFloor: true as boolean | Partial<VideoLayerFloorConfig>,
    mediaOrderWarning: true,
    regionStore: true,
    ...options,
  };
  if (registered) return;
  registered = true;

  installDOMException();
  webrtcRegisterGlobals();
  if (opts.mapAudioConstraints && Platform.OS === 'android') {
    GravixNoiseSuppression.instance.joinDefaultMode =
      opts.noiseSuppressionOnJoin || null;
    installAndroidCaptureConstraints({
      webrtcAgc: opts.androidWebRtcAgc,
      beforeAudioCapture: () => {
        // recordable audio: the voice profile before the mic opens (no-op when off)
        gravixRecordableAudio.onMicCaptureStarting();
        return GravixNoiseSuppression.instance.processingForCapture();
      },
    });
  }
  // outermost getUserMedia wrapper: keeps a live effect camera from being evicted
  if (opts.cameraGuard !== false) installGravixCameraGuard();
  if (opts.autoConfigureAudioSession) {
    setupIOSAudioManagement(
      opts.preferSpeakerOutput,
      opts.iosAudioSessionPolicy
    );
  }
  const info: GravixReactNativeGlobal = {
    platform: Platform.OS,
    devicePixelRatio: PixelRatio.get(),
  };
  (
    globalThis as { GravixReactNativeGlobal?: GravixReactNativeGlobal }
  ).GravixReactNativeGlobal = info;
  setupURLPolyfill();
  fixUserAgent();
  shimPromiseAllSettled();
  shimArrayAt();
  shimCryptoRandom();
  installTextCoding();
  if (opts.cryptoHmacShim) installSubtleHmacShim();
  installGlobalEventTarget();
  gravixRoomMicPolicy.releasesMic = opts.muteReleasesMic;
  if (opts.muteReleasesMic) installRoomMicHooks(Room);
  installRemoteVolumeHook(Room);
  if (Platform.OS === 'android') {
    // the tap does nothing while the mode is off; installed so
    // gravixRecordableAudio.setEnabled(true) also works at run time
    installRecordableAudioHook(Room);
    if (opts.recordableAudio === true)
      gravixRecordableAudio.setEnabled(true).catch(() => {});
  }
  if (Platform.OS === 'android') {
    // tap installed always: run-time opt-in works and a disconnect still
    // resets the per-call budget
    const sr = opts.publishStallRecovery;
    if (typeof sr === 'object')
      Object.assign(gravixPublishStallRecovery.config, { enabled: true }, sr);
    else gravixPublishStallRecovery.config.enabled = sr === true;
    installPublishStallRecovery(Room);
    const lf = opts.videoLayerFloor;
    if (typeof lf === 'object')
      Object.assign(gravixVideoLayerFloor.config, { enabled: true }, lf);
    else gravixVideoLayerFloor.config.enabled = lf !== false;
    installVideoLayerFloor(Room);
  } else {
    gravixPublishStallRecovery.config.enabled = false;
    gravixVideoLayerFloor.config.enabled = false;
  }
  gravixVideoView.remountOnTrackChange = opts.videoViewRemount !== false;
  gravixVideoView.renderPresence = opts.videoViewRenderPresence !== false;
  gravixCameraFlip.keepCaptureFormat = opts.cameraFlipKeepFormat !== false;
  gravixMediaOrderWarning.enabled = opts.mediaOrderWarning !== false;
  installMediaOrderWarning(Room);
  shimWebStreams();
  if (opts.regionStore) installRegionStore(gravixCore);
  if (opts.networkInfo !== false) {
    const source = opts.networkInfo ?? createNativeNetworkSource();
    if (source) installNetworkInfo(gravixCore, source);
  }
  // the core's remote-video receive watcher: no `document` here, AppState says
  // when the app is in the background (rollback: GravixReceiveWatch.enabled = false)
  installReceiveWatchAppState(
    (gravixCore as { GravixReceiveWatch?: unknown }).GravixReceiveWatch
  );
}

/** Test hook: lets a test call `registerGlobals` again. @internal */
export function __resetRegisterGlobalsForTests(): void {
  registered = false;
}

function fixUserAgent() {
  // webrtc-adapter (bundled in gravix-rtc) reads navigator.userAgent.
  const nav = (
    globalThis as { navigator?: { userAgent?: string; product?: string } }
  ).navigator;
  if (nav && nav.userAgent === undefined) {
    nav.userAgent = nav.product ?? 'Unknown';
  }
}

function shimPromiseAllSettled() {
  if (typeof Promise.allSettled !== 'function') {
    require('promise.allsettled').shim();
  }
}

function shimArrayAt() {
  // sdp-transform uses Array.prototype.at.
  if (!Array.prototype.at) {
    require('array.prototype.at').shim();
  }
}

/* eslint-disable no-bitwise */
type CryptoLike = {
  getRandomValues?: <T extends ArrayBufferView | null>(arr: T) => T;
  randomUUID?: () => string;
};

function shimCryptoRandom() {
  const g = globalThis as { crypto?: CryptoLike };
  if (!g.crypto) (g as { crypto: object }).crypto = {};
  const c = g.crypto as CryptoLike;
  if (typeof c.getRandomValues !== 'function') {
    // Used for ids only (never for key material: E2EE is not supported here).
    c.getRandomValues = (<T extends ArrayBufferView | null>(arr: T): T => {
      if (arr) {
        const bytes = new Uint8Array(
          arr.buffer,
          arr.byteOffset,
          arr.byteLength
        );
        for (let i = 0; i < bytes.length; i++)
          bytes[i] = (Math.random() * 256) | 0;
      }
      return arr;
    }) as CryptoLike['getRandomValues'];
  }
  if (typeof c.randomUUID !== 'function') {
    c.randomUUID = (() =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        const v = ch === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      })) as CryptoLike['randomUUID'];
  }
}
/* eslint-enable no-bitwise */

function shimWebStreams() {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.WritableStream === 'undefined')
    g.WritableStream = WritableStream;
  if (typeof g.ReadableStream === 'undefined')
    g.ReadableStream = ReadableStream;
  if (typeof g.CountQueuingStrategy === 'undefined')
    g.CountQueuingStrategy = CountQueuingStrategy;
  if (typeof g.TransformStream === 'undefined')
    g.TransformStream = TransformStream;
}

/**
 * React Native's global object (`window`) has no add/removeEventListener;
 * gravix-rtc's `startRegionMeasurement()` without `networkEvents` falls back
 * to `window` (online / offline). Listeners are kept but never fire: pass
 * `networkEvents` (e.g. from @react-native-community/netinfo) for real ones.
 */
function installGlobalEventTarget(): void {
  const g = globalThis as {
    addEventListener?: unknown;
    removeEventListener?: unknown;
    dispatchEvent?: unknown;
    EventTarget?: new () => EventTarget;
  };
  if (typeof g.addEventListener === 'function' || !g.EventTarget) return;
  const t = new g.EventTarget();
  g.addEventListener = t.addEventListener.bind(t);
  g.removeEventListener = t.removeEventListener.bind(t);
  if (typeof g.dispatchEvent !== 'function')
    g.dispatchEvent = t.dispatchEvent.bind(t);
}
